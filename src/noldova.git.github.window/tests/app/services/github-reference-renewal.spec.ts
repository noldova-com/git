/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException } from "@noldova/desktop.window";
import { CheckState, HostBranch, HostItem, HostItemList, HostReferenceList, HostRun, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { GitChipsInView } from "@noldova/git.window";
import { LinkReference, LinkReferenceImage } from "@noldova/ui.components.angular";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GitHubReferenceRead } from "../../../src/app/models/github-reference-read.ts";
import { GitHubReferenceLinks } from "../../../src/app/services/github-reference-links.ts";
import { GitHubReferenceRenewal } from "../../../src/app/services/github-reference-renewal.ts";
import { DeferredResponse } from "../../fixtures/deferred-response.fixture.ts";
import { PartReadError } from "../../fixtures/part-read-error.fixture.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";

describe("GitHubReferenceRenewal", () => {
  const itemsMethod = "git-github.readReferences";
  const runMethod = "git-github.readRun";
  const branchMethod = "git-github.readBranch";
  const changedEvent = "git-github.pullRequestsChanged";
  const start = 1_793_000_000_000;
  const minute = 60_000;
  const issueUrl = (number: number): string => `https://github.com/octocat/hello-world/issues/${String(number)}`;
  const runUrl = (id: number): string => `https://github.com/octocat/hello-world/actions/runs/${String(id)}`;
  const itemOf = (number: number, state: ReferenceState = ReferenceState.Open): HostItem => HostItem.fromJson({
    reference: { host: "git-github", owner: "octocat", repository: "hello-world", number }, kind: ReferenceKind.Issue, state,
    title: "Fix the greeting", url: issueUrl(number), author: null, createdAt: start,
    closedAt: state === ReferenceState.Open ? null : start, comments: 0, changes: null
  });
  const runOf = (id: number, finishedAt: number | null = null): HostRun => HostRun.fromJson({
    reference: { host: "git-github", owner: "octocat", repository: "hello-world", kind: ReferenceKind.Run, id: String(id) }, name: "CI",
    state: finishedAt === null ? CheckState.Running : CheckState.Succeeded, url: runUrl(id), author: null, branch: "main",
    commit: "6dcb09b5b57875f334f61aebed695e2e4193db5e", startedAt: start, finishedAt, failed: 0, passed: 1
  });
  const branchUrl = (name: string): string => `https://github.com/octocat/hello-world/tree/${name}`;
  const branchOf = (name: string, title: string): HostBranch => HostBranch.fromJson({
    reference: { host: "git-github", owner: "octocat", repository: "hello-world", kind: ReferenceKind.Branch, id: name }, url: branchUrl(name),
    commit: "6dcb09b5b57875f334f61aebed695e2e4193db5e", title, author: null, authoredAt: start, pullRequest: null
  });
  const closed = (parameters: JsonValue): JsonValue => new HostItemList(HostReferenceList.fromJson(parameters).references
    .map(t => itemOf(t.number, ReferenceState.ClosedDone))).toJson();
  let context: ReferenceContext;
  let reads: Map<string, GitHubReferenceRead>;
  let renewal: GitHubReferenceRenewal;
  let place: HTMLElement;

  const remember = (url: string, answer: HostItem | HostRun | HostBranch): GitHubReferenceRead => {
    const link = GitHubReferenceLinks.ofAnyServer(url);
    if (link === null)
      throw new PartReadError(`${url} isn't a GitHub item.`);
    const read = new GitHubReferenceRead(link.reference, new LinkReference(link.reference.text, "Issue", new LinkReferenceImage("data:,")), true);
    read.show(read.start(), answer);
    reads.set(link.key, read);
    return read;
  };
  const draw = (url: string): void => {
    const chip = document.createElement("a");
    chip.setAttribute("nol-link-reference-chip", "");
    chip.href = url;
    chip.textContent = "chip";
    place.append(chip, " ");
  };
  const show = (number: number): GitHubReferenceRead => {
    draw(issueUrl(number));
    return remember(issueUrl(number), itemOf(number));
  };
  const settleAsync = async (): Promise<void> => {
    await GitChipsInView.readAsync();
    const { port1, port2 } = new MessageChannel();
    const done = new Promise<unknown>(resolve => port1.addEventListener("message", resolve, { once: true }));
    port1.start();
    port2.postMessage(null);
    await done;
    port1.close();
  };
  const focusAsync = async (): Promise<void> => {
    window.dispatchEvent(new Event("focus"));
    await settleAsync();
  };
  const tell = (...numbers: readonly number[]): void => context.emitModule(changedEvent, new HostReferenceList(numbers.map(t => itemOf(t).reference)).toJson());
  const asked = (): readonly (readonly number[])[] => context.requests.filter(t => t.method === itemsMethod)
    .map(t => HostReferenceList.fromJson(t.parameters).references.map(u => u.number));
  const stateOf = (read: GitHubReferenceRead): string | null => read.item()?.state?.label ?? null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: start });
    context = new ReferenceContext().answerModule(itemsMethod, closed);
    reads = new Map();
    place = document.createElement("div");
    document.body.append(place);
    renewal = new GitHubReferenceRenewal(context, reads);
  });

  afterEach(() => {
    renewal.stop();
    place.remove();
    vi.useRealTimers();
  });

  it("reads the chips in view again in one request on the window's focus, and none out of view, unknown or that no longer change", async () => {
    const seen = [show(1), show(2)];
    const away = remember(issueUrl(3), itemOf(3));
    draw(issueUrl(4));
    draw("https://example.com/other");
    draw(runUrl(5));
    remember(runUrl(5), runOf(5, start));

    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([asked(), context.requests.length, [...seen, away].map(stateOf)]).toEqual([[[1, 2]], 1, ["Closed", "Closed", "Open"]]);
  });

  it("reads each chip at most once a minute, however often the window takes the focus", async () => {
    show(1);

    vi.advanceTimersByTime(minute - 1);
    await focusAsync();
    const early = asked().length;
    vi.advanceTimersByTime(1);
    await focusAsync();
    await focusAsync();
    show(2);
    vi.advanceTimersByTime(minute - 1);
    await focusAsync();
    const between = asked().length;
    vi.advanceTimersByTime(1);
    await focusAsync();

    expect([early, between, asked()]).toEqual([0, 1, [[1], [1, 2]]]);
  });

  it("keeps what the chips show while a read runs, when it fails and for one left out, logs it without a name, and starts no read beside it", async () => {
    const response = new DeferredResponse();
    context.answerModule(itemsMethod, () => response.promise);
    const read = show(1);
    const before = read.item();

    vi.advanceTimersByTime(minute);
    await focusAsync();
    vi.advanceTimersByTime(minute);
    await focusAsync();
    const during = [asked().length, read.item()];
    response.reject(new RuntimeRequestException(FailureCode.Unavailable, "octocat/hello-world: GitHub answered 502."));
    await settleAsync();
    const failed = read.item();
    context.answerModule(itemsMethod, () => new HostItemList([itemOf(9)]).toJson());
    vi.advanceTimersByTime(minute);
    await focusAsync();
    context.answerModule(itemsMethod, () => Promise.reject("stopped"));
    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect(during).toEqual([1, before]);
    expect([failed, read.item()].every(t => t === before)).toBe(true);
    expect(context.lines.map(t => t.replace(/: \w+$/, ""))).toEqual(Array.from({ length: 3 },
      () => "Reading GitHub references again failed, so they show as before"));
    expect(context.lines.join(" ")).not.toMatch(/octocat|502/);
  });

  it("reads at most five unfinished runs again at a time, and the others the next time, and keeps a run GitHub doesn't show", async () => {
    const runs = [1, 2, 3, 4, 5, 6].map(t => {
      draw(runUrl(t));
      return remember(runUrl(t), runOf(t));
    });
    context.answerModule(runMethod, t => String(Object(t).id) === "1" ? null : runOf(Number(Object(t).id), start).toJson());

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const first = context.requests.length;
    await focusAsync();

    expect([first, context.requests.map(t => Number(Object(t.parameters).id)), runs.map(t => t.canChange)])
      .toEqual([5, [1, 2, 3, 4, 5, 6], [true, false, false, false, false, false]]);
  });

  it("reads the chips read longest ago first, so five branches never keep a run after them from being read again", async () => {
    const names = ["a", "b", "c", "d", "e"];
    for (const name of names) {
      draw(branchUrl(name));
      remember(branchUrl(name), branchOf(name, "Fix the greeting"));
    }
    draw(runUrl(1));
    const run = remember(runUrl(1), runOf(1));
    context.answerModule(branchMethod, t => branchOf(String(Object(t).id), "Fix the greeting").toJson()).answerModule(runMethod, () => runOf(1, start).toJson());

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const first = context.requests.map(t => Object(t.parameters).id);
    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([first, context.requests.slice(5).map(t => Object(t.parameters).id), run.canChange]).toEqual([names, ["1", "a", "b", "c", "d"], false]);
  });

  it("reads the branches in view again, shows a newer commit, turns a branch that's gone plain and keeps one whose read fails", async () => {
    const branches = ["main", "fix/greeting", "Main"].map(t => {
      draw(branchUrl(t));
      return remember(branchUrl(t), branchOf(t, "Fix the greeting"));
    });
    context.answerModule(branchMethod, t => {
      const name = String(Object(t).id);
      if (name === "Main")
        throw new RuntimeRequestException(FailureCode.Unavailable, "GitHub answered 502.");
      return name === "main" ? branchOf(name, "Greet by name").toJson() : null;
    });

    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect(branches.map(t => t.item()?.details[0]?.value ?? null)).toEqual(["6dcb09b Greet by name", null, "6dcb09b Fix the greeting"]);
    expect([context.requests.map(t => Object(t.parameters).id), context.lines.length]).toEqual([["main", "fix/greeting", "Main"], 1]);
  });

  it("reads a chip again when it's told of a change, at once when its last read is a minute old and else once it is, joining the changes", async () => {
    const reading = [show(1), show(2)];

    vi.advanceTimersByTime(minute / 2);
    tell(1, 7);
    tell(1);
    vi.advanceTimersByTime(minute / 2 - 1);
    await settleAsync();
    const early = asked().length;
    vi.advanceTimersByTime(1);
    await settleAsync();
    tell(2);
    vi.advanceTimersByTime(0);
    await settleAsync();

    expect([early, asked(), reading.map(stateOf)]).toEqual([0, [[1], [2]], ["Closed", "Closed"]]);
  });

  it("reads no chip out of view when it's told of a change, nor one forgotten meanwhile", async () => {
    remember(issueUrl(1), itemOf(1));
    show(2);

    tell(1, 2);
    reads.delete("octocat/hello-world#2");
    vi.advanceTimersByTime(minute);
    await settleAsync();
    vi.advanceTimersByTime(minute);
    await settleAsync();

    expect(asked()).toEqual([]);
  });

  it("reads a chip told of a change during another read once its own minute is over", async () => {
    const response = new DeferredResponse();
    context.answerModule(itemsMethod, () => response.promise);
    show(1);
    vi.advanceTimersByTime(minute / 2);
    show(2);
    tell(2);
    vi.advanceTimersByTime(minute / 2);
    await focusAsync();

    vi.advanceTimersByTime(minute / 2);
    tell(1);
    await settleAsync();
    const during = asked();
    context.answerModule(itemsMethod, closed);
    response.resolve(new HostItemList([]).toJson());
    await settleAsync();
    vi.advanceTimersByTime(0);
    await settleAsync();
    const after = asked();
    vi.advanceTimersByTime(minute / 2);
    await settleAsync();

    expect([during, after, asked()]).toEqual([[[1]], [[1], [2]], [[1], [2], [1]]]);
  });

  it("reads every chip in view after a read for a change when the window takes the focus meanwhile", async () => {
    show(1);
    show(2);
    vi.advanceTimersByTime(minute);

    tell(1);
    vi.advanceTimersByTime(0);
    window.dispatchEvent(new Event("focus"));
    await settleAsync();
    const joined = asked();
    const response = new DeferredResponse();
    context.answerModule(itemsMethod, () => response.promise);
    vi.advanceTimersByTime(minute);
    tell(1);
    vi.advanceTimersByTime(0);
    await settleAsync();
    window.dispatchEvent(new Event("focus"));
    context.answerModule(itemsMethod, closed);
    response.resolve(new HostItemList([]).toJson());
    await settleAsync();
    await settleAsync();

    expect([joined, asked()]).toEqual([[[1, 2]], [[1, 2], [1], [2]]]);
  });

  it("reads nothing more once it's stopped, also when it stops while it looks for the chips", async () => {
    show(1);
    vi.advanceTimersByTime(minute / 2);
    tell(1);
    vi.advanceTimersByTime(minute / 2 - 1);
    vi.setSystemTime(start + minute);

    window.dispatchEvent(new Event("focus"));
    renewal.stop();
    await settleAsync();
    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([asked(), context.heardEvents]).toEqual([[], []]);
  });
});
