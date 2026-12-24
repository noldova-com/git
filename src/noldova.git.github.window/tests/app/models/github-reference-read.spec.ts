/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed } from "@angular/core";
import { CheckState, HostActivityReference, HostBranch, HostCommit, HostItem, HostPerson, HostReference, HostRun, ReferenceKind,
  ReferenceState } from "@noldova/git.hosting.protocol";
import { LinkReference, LinkReferenceImage } from "@noldova/ui.components.angular";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GitHubReferenceRead } from "../../../src/app/models/github-reference-read.ts";

describe("GitHubReferenceRead", () => {
  const url: string = "https://github.com/octocat/hello-world/issues/42";
  const commitId: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
  const reference: HostReference = new HostReference("git-github", "octocat", "hello-world", 42);
  const pending: LinkReference = new LinkReference("octocat/hello-world#42", "Pull request", new LinkReferenceImage("data:,"));
  const author: HostPerson = new HostPerson("monalisa", "data:image/png;base64,AA==", null);
  const itemOf = (state: ReferenceState = ReferenceState.Open, title: string = "Fix the greeting", by: HostPerson | null = author): HostItem =>
    new HostItem(reference, ReferenceKind.Issue, state, title, url, by, 1_793_000_000_000, state === ReferenceState.Open ? null : 1_793_000_060_000, 0, null);
  const runOf = (finishedAt: number | null): HostRun =>
    new HostRun(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7"), "CI",
      finishedAt === null ? CheckState.Running : CheckState.Succeeded, "https://github.com/octocat/hello-world/actions/runs/7", null, "main", commitId,
      1_793_000_000_000, finishedAt, 0, 0);
  const branchOf = (title: string): HostBranch =>
    new HostBranch(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch, "main"),
      "https://github.com/octocat/hello-world/tree/main", commitId, title, null, 1_793_000_000_000, null);
  const shown = (item: GitHubReferenceRead): readonly (string | null | undefined)[] => [item.item()?.title, item.item()?.state?.label];
  const answered = (answer: HostItem | HostRun | HostCommit | HostBranch): GitHubReferenceRead => {
    const item: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, true);
    item.show(item.start(), answer);
    return item;
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("holds the reference and its pending look, and shows the pending look at first only when asked to", () => {
    const visible: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, true);
    const hidden: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, false);

    expect([visible.reference, visible.pending, visible.item(), hidden.item()]).toEqual([reference, pending, pending, null]);
  });

  it("shows the pending look when asked to while nothing shows, and keeps what shows when asked again", () => {
    const item: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, false);

    item.showPending();
    const asked: LinkReference | null = item.item();
    item.show(item.start(), itemOf());
    item.showPending();

    expect([asked, shown(item)]).toEqual([pending, ["Fix the greeting", "Open"]]);
  });

  it("starts a read while a message is drawn, for a link with a pending look, a hidden one and one without, and changes nothing that shows", () => {
    const items: readonly GitHubReferenceRead[] = [new GitHubReferenceRead(reference, pending, true), new GitHubReferenceRead(reference, pending, false),
      new GitHubReferenceRead(reference, null, true)];
    const drawn = computed(() => items.map(t => t.start()));

    expect([drawn(), items.map(t => t.item())]).toEqual([[1, 1, 1], [pending, null, null]]);
  });

  it("shows the newest read's answer, a missing one too, and drops an older read's", () => {
    const item: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, true);

    const older: number = item.start();
    const newer: number = item.start();
    const late: boolean = item.show(older, itemOf());
    const afterLate: LinkReference | null = item.item();
    const wasAnswered: boolean = item.show(newer, null);

    expect([late, afterLate, wasAnswered, item.item()]).toEqual([false, pending, true, null]);
  });

  it("hides the item when it stops, and drops the answer of a read that ran before", () => {
    const item: GitHubReferenceRead = new GitHubReferenceRead(reference, pending, true);

    const attempt: number = item.start();
    item.stop();
    const stopped: LinkReference | null = item.item();
    const late: boolean = item.show(attempt, itemOf());

    expect([stopped, late, item.item()]).toEqual([null, false, null]);
  });

  it("can change once read, except a merged pull request, a finished run and a commit", () => {
    const merged: HostItem = HostItem.fromJson({ ...itemOf(ReferenceState.ClosedDone).toJson(), kind: "PullRequest", state: "Merged",
      changes: { additions: 1, deletions: 1, changedFiles: 1, headBranch: "fix", baseBranch: "main", headCommit: commitId } });
    const commit: HostCommit = new HostCommit(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, commitId),
      commitId, "Fix", "https://github.com/octocat/hello-world/commit/6dcb09b", null, 1_793_000_000_000, 1, 1, 1);

    expect([itemOf(), itemOf(ReferenceState.ClosedDone), runOf(null), merged, runOf(1_793_000_060_000), commit, branchOf("Fix")].map(t => answered(t).canChange))
      .toEqual([true, true, true, false, false, false, true]);
    expect(new GitHubReferenceRead(reference, pending, true).canChange).toBe(false);
  });

  it("is due a minute after its last read or renewal started", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const item: GitHubReferenceRead = answered(itemOf());

    const read: number = item.dueAt;
    now.mockReturnValue(90_000);
    item.startRenewal();

    expect([read, item.dueAt]).toEqual([61_000, 150_000]);
  });

  it("shows a renewal's new state and title with the author it had, and keeps the very same look when nothing changed", () => {
    const item: GitHubReferenceRead = answered(itemOf());
    const before: LinkReference | null = item.item();

    item.startRenewal();
    item.renew(itemOf(ReferenceState.Open, "Fix the greeting", new HostPerson("monalisa", null, null)));
    const same: LinkReference | null = item.item();
    item.renew(itemOf(ReferenceState.ClosedDone, "Fix the greeting", null));

    expect(same).toBe(before);
    expect([shown(item), item.item()?.author?.image]).toEqual([["Fix the greeting", "Closed"], author.avatar]);
  });

  it("shows a run's progress", () => {
    const item: GitHubReferenceRead = answered(runOf(null));

    item.startRenewal();
    item.renew(runOf(1_793_000_060_000));

    expect([shown(item)[0], item.canChange]).toEqual(["CI", false]);
  });

  it("shows nothing while a read without a pending look runs", () => {
    const item: GitHubReferenceRead = new GitHubReferenceRead(reference, null, true);

    const before: LinkReference | null = item.item();
    const attempt: number = item.start();
    const during: LinkReference | null = item.item();
    item.show(attempt, branchOf("Fix the greeting"));

    expect([before, during, shown(item)]).toEqual([null, null, ["main", "Branch"]]);
  });

  it("shows a branch's newer commit, turns plain once it's gone, and keeps a branch another read started for meanwhile", () => {
    const item: GitHubReferenceRead = answered(branchOf("Fix the greeting"));
    const other: GitHubReferenceRead = answered(branchOf("Fix the greeting"));

    item.startRenewal();
    item.renew(branchOf("Greet by name"));
    const newer: string | undefined = item.item()?.details[0]?.value;
    item.renewAsGone();
    other.startRenewal();
    other.start();
    other.renewAsGone();

    expect([newer, item.item(), item.canChange, shown(other)]).toEqual(["6dcb09b Greet by name", null, false, ["main", "Branch"]]);
  });

  it("drops a renewal once another read started, the item stopped, or a read found nothing", () => {
    const items: readonly GitHubReferenceRead[] = [answered(itemOf()), answered(itemOf()), answered(itemOf())];
    for (const item of items)
      item.startRenewal();

    items[0]?.start();
    items[1]?.stop();
    items[2]?.show(1, null);
    for (const item of items)
      item.renew(itemOf(ReferenceState.ClosedDone));

    expect(items.map(shown)).toEqual([["Fix the greeting", "Open"], [undefined, undefined], [undefined, undefined]]);
  });
});
