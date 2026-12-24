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
import { HostAvatar, HostChanges, HostItem, HostItemList, HostPerson, HostReference, HostReferenceList, HostWorkItem, HostWorkItemDetail, HostWorkItemList,
  HostWorkItemType, ReferenceKind, ReferenceState, WorkItemCategory, WorkItemsQuery } from "@noldova/git.hosting.protocol";
import { GitChipsInView } from "@noldova/git.window";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AzureDevOpsReferenceAnswer } from "../../../src/app/models/azure-devops-reference-answer.ts";
import type { AzureDevOpsReferenceLink } from "../../../src/app/models/azure-devops-reference-link.ts";
import { AzureDevOpsReferenceRead } from "../../../src/app/models/azure-devops-reference-read.ts";
import { AzureDevOpsReferenceAnswers } from "../../../src/app/services/azure-devops-reference-answers.ts";
import { AzureDevOpsReferenceLinks } from "../../../src/app/services/azure-devops-reference-links.ts";
import { AzureDevOpsReferenceLooks } from "../../../src/app/services/azure-devops-reference-looks.ts";
import { AzureDevOpsReferenceRenewal } from "../../../src/app/services/azure-devops-reference-renewal.ts";
import { DeferredResponse } from "../../fixtures/deferred-response.fixture.ts";
import { PartReadError } from "../../fixtures/part-read-error.fixture.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";

describe("AzureDevOpsReferenceRenewal", () => {
  const workItemsMethod = "git-azure-devops.readWorkItems";
  const pullRequestsMethod = "git-azure-devops.readReferences";
  const pullRequestMethod = "git-azure-devops.readReference";
  const avatarMethod = "git-azure-devops.readPersonAvatar";
  const start = 1_793_000_000_000;
  const minute = 60_000;
  const repository = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  const commit = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
  const pushed = "7638417db6d59f3c431d3e1f261cc637155684cd";
  const avatar = "data:image/png;base64,iVBORw0KGgo=";
  const itemUrl = (id: number, organization: string = "fabrikam"): string => `https://dev.azure.com/${organization}/web/_workitems/edit/${String(id)}`;
  const pullUrl = (number: number): string => `https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/${String(number)}`;
  const itemOf = (id: number, state: string = "Active", login: string = "monalisa@example.com", organization: string = "fabrikam"): HostWorkItem =>
    new HostWorkItem("git-azure-devops", organization, "web", id, new HostWorkItemType("Bug", "CC293D", "icon_insect"), "The greeting is cut short", state,
      WorkItemCategory.InProgress, itemUrl(id, organization), new HostPerson(login, null, null), null, null, null);
  const pullOf = (number: number, state: ReferenceState = ReferenceState.Open, changes: HostChanges | null = new HostChanges(12, 3, 2, "feature/greeting", "main", commit)): HostItem =>
    new HostItem(new HostReference("git-azure-devops", "fabrikam", repository, number), ReferenceKind.PullRequest, state, "Fix the greeting", pullUrl(number),
      new HostPerson("octocat@example.com", null, null), start, state === ReferenceState.Open || state === ReferenceState.Draft ? null : start, 0, changes);
  const listOf = (...items: readonly HostWorkItem[]): JsonValue =>
    new HostWorkItemList(items.map(t => new HostWorkItemDetail(t, null, null, null, null, null, [], [], 0, [])), false).toJson();
  const closed = (parameters: JsonValue): JsonValue => {
    const { ids, organization } = WorkItemsQuery.fromJson(parameters);
    return listOf(...ids.map(t => itemOf(t, "Closed", "monalisa@example.com", organization)));
  };
  const completed = (parameters: JsonValue): JsonValue => new HostItemList(HostReferenceList.fromJson(parameters).references
    .map(t => pullOf(t.number, ReferenceState.Merged, HostChanges.uncounted("feature/greeting", "main", commit)))).toJson();
  let context: ReferenceContext;
  let reads: Map<string, AzureDevOpsReferenceRead>;
  let renewal: AzureDevOpsReferenceRenewal;
  let place: HTMLElement;

  const linkOf = (url: string): AzureDevOpsReferenceLink => {
    const link = AzureDevOpsReferenceLinks.of(url);
    if (link === null)
      throw new PartReadError(`${url} isn't an Azure DevOps item.`);
    return link;
  };
  const remember = (link: AzureDevOpsReferenceLink, item: HostWorkItem | HostItem): AzureDevOpsReferenceRead => {
    const read = new AzureDevOpsReferenceRead(link, AzureDevOpsReferenceLooks.pendingOf(link));
    read.show(read.start(), new AzureDevOpsReferenceAnswer(item, avatar));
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
  const show = (item: HostWorkItem | HostItem): AzureDevOpsReferenceRead => {
    draw(item.url);
    return remember(linkOf(item.url), item);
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
  const itemsAsked = (): readonly JsonValue[] => context.requests.filter(t => t.method === workItemsMethod).map(t => t.parameters);
  const pullsAsked = (): readonly (readonly number[])[] => context.requests.filter(t => t.method === pullRequestsMethod)
    .map(t => HostReferenceList.fromJson(t.parameters).references.map(u => u.number));
  const stateOf = (read: AzureDevOpsReferenceRead): string | null => read.item()?.workItemState?.label ?? read.item()?.state?.label ?? null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    context = new ReferenceContext().answerModule(workItemsMethod, closed).answerModule(pullRequestsMethod, completed);
    reads = new Map();
    place = document.createElement("div");
    document.body.append(place);
    renewal = new AzureDevOpsReferenceRenewal(context, reads, new AzureDevOpsReferenceAnswers(context), t => AzureDevOpsReferenceLinks.of(t));
  });

  afterEach(() => {
    renewal.stop();
    place.remove();
    vi.useRealTimers();
  });

  it("reads the chips in view again on the window's focus, an organization's work items in one request and the pull requests in another, and none out of view, "
    + "unknown or completed", async () => {
    const seen = [show(itemOf(1)), show(itemOf(2)), show(itemOf(3, "Active", "monalisa@example.com", "contoso")), show(pullOf(7)), show(pullOf(8))];
    const away = remember(linkOf(itemUrl(4)), itemOf(4));
    show(pullOf(9, ReferenceState.Merged));
    draw(itemUrl(5));
    draw("https://example.com/other");

    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([seen.map(stateOf), stateOf(away)]).toEqual([["Closed", "Closed", "Closed", "Completed", "Completed"], "Active"]);
    expect(itemsAsked()).toEqual([{ host: "git-azure-devops", organization: "fabrikam", project: "web", scope: "Ids", ids: [1, 2] },
      { host: "git-azure-devops", organization: "contoso", project: "web", scope: "Ids", ids: [3] }]);
    expect([pullsAsked(), context.requests.length]).toEqual([[[7, 8]], 3]);
  });

  it("reads each chip at most once a minute, however often the window takes the focus", async () => {
    context.answerModule(workItemsMethod, t => listOf(...WorkItemsQuery.fromJson(t).ids.map(u => itemOf(u))));
    show(itemOf(1));

    vi.advanceTimersByTime(minute - 1);
    await focusAsync();
    const early = itemsAsked().length;
    vi.advanceTimersByTime(1);
    await focusAsync();
    await focusAsync();
    vi.advanceTimersByTime(minute - 1);
    await focusAsync();
    const between = itemsAsked().length;
    vi.advanceTimersByTime(1);
    await focusAsync();

    expect([early, between, itemsAsked().length]).toEqual([0, 1, 2]);
  });

  it("keeps what the chips show while a read runs, when it fails and for one left out, and logs a failure by its error's name alone", async () => {
    const response = new DeferredResponse();
    context.answerModule(workItemsMethod, () => response.promise).answerModule(pullRequestsMethod, () => Promise.reject("fabrikam stopped"));
    const chips = [show(itemOf(1)), show(pullOf(7))];
    const before = chips.map(t => t.item());
    const isKept = (): boolean => chips.every((t, index) => t.item() === before[index]);

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const kept = [isKept()];
    response.reject(new RuntimeRequestException(FailureCode.Unavailable, "fabrikam: Azure DevOps answered 502."));
    await settleAsync();
    kept.push(isKept());
    context.answerModule(workItemsMethod, () => listOf(itemOf(9))).answerModule(pullRequestsMethod, () => new HostItemList([]).toJson());
    vi.advanceTimersByTime(minute);
    await focusAsync();
    kept.push(isKept());

    expect(kept).toEqual([true, true, true]);
    expect(context.lines).toEqual(["string", "RuntimeRequestException"].map(t => `Reading Azure DevOps references again failed, so they show as before: ${t}`));
  });

  it("follows a focus that comes during a read with another read, and starts none beside it", async () => {
    const response = new DeferredResponse();
    context.answerModule(workItemsMethod, () => response.promise);
    show(itemOf(1));

    vi.advanceTimersByTime(minute);
    await focusAsync();
    vi.advanceTimersByTime(minute);
    await focusAsync();
    const during = itemsAsked().length;
    context.answerModule(workItemsMethod, closed);
    response.resolve(listOf(itemOf(1)));
    await settleAsync();
    await settleAsync();

    expect([during, itemsAsked().length]).toEqual([1, 2]);
  });

  it("reads at most 20 pull requests at a time, the ones read longest ago first", async () => {
    const answers = (parameters: JsonValue): JsonValue => new HostItemList(HostReferenceList.fromJson(parameters).references.map(t => pullOf(t.number))).toJson();
    context.answerModule(pullRequestsMethod, answers);
    for (let number = 1; number <= 22; number++)
      show(pullOf(number));

    vi.advanceTimersByTime(minute);
    await focusAsync();
    vi.advanceTimersByTime(minute);
    await focusAsync();

    const first = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(pullsAsked()).toEqual([first, [21, 22, ...first.slice(0, 18)]]);
  });

  it("keeps a pull request's counts and its creator's picture while its commit stays, and reads it in full once it has a new one", async () => {
    const chip = show(pullOf(7));
    const lines = (): readonly unknown[] => [stateOf(chip), chip.item()?.diff?.added ?? null, chip.item()?.author?.image ?? null];
    context.answerModule(avatarMethod, () => new HostAvatar(avatar).toJson());
    context.answerModule(pullRequestsMethod, () => new HostItemList([pullOf(7, ReferenceState.Draft, HostChanges.uncounted("feature/greeting", "main", commit))]).toJson());

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const same = lines();
    const asked = context.methods.length;
    context.answerModule(pullRequestsMethod, () => new HostItemList([pullOf(7, ReferenceState.Open, HostChanges.uncounted("feature/greeting", "main", pushed))]).toJson());
    context.answerModule(pullRequestMethod, () => Promise.reject(new RangeError("Unexpected.")));
    vi.advanceTimersByTime(minute);
    await focusAsync();
    const failed = lines();
    context.answerModule(pullRequestMethod, () => null);
    vi.advanceTimersByTime(minute);
    await focusAsync();
    const gone = lines();
    context.answerModule(pullRequestMethod, () => pullOf(7, ReferenceState.Open, new HostChanges(40, 5, 6, "feature/greeting", "main", pushed)).toJson());
    vi.advanceTimersByTime(minute);
    await focusAsync();
    await settleAsync();

    expect([same, asked, failed, gone, lines()]).toEqual([["Draft", 12, avatar], 1, ["Active", 12, avatar], ["Active", 12, avatar], ["Active", 40, avatar]]);
    expect(context.lines).toEqual(["Reading Azure DevOps references again failed, so they show as before: RangeError"]);
  });

  it("reads a completed pull request again until its new commit's counts were read, and then no more", async () => {
    const chip = show(pullOf(7));
    const lines = (): readonly unknown[] => [stateOf(chip), chip.item()?.diff?.added ?? null, pullsAsked().length];
    context.answerModule(pullRequestsMethod, () => new HostItemList([pullOf(7, ReferenceState.Merged, HostChanges.uncounted("feature/greeting", "main", pushed))]).toJson());
    context.answerModule(pullRequestMethod, () => Promise.reject(new RangeError("Unexpected.")));

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const failed = lines();
    context.answerModule(pullRequestMethod, () => pullOf(7, ReferenceState.Merged, new HostChanges(40, 5, 6, "feature/greeting", "main", pushed)).toJson());
    vi.advanceTimersByTime(minute);
    await focusAsync();
    await settleAsync();
    const counted = lines();
    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([failed, counted, lines()]).toEqual([["Completed", 12, 1], ["Completed", 40, 2], ["Completed", 40, 2]]);
  });

  it("reads new commits' counts and new assignees' pictures four at a time together, and starts none of those waiting once it's stopped", async () => {
    const numbers = [1, 2, 3, 4, 5, 6];
    const responses: DeferredResponse[] = [];
    const holdNext = (): Promise<JsonValue> => {
      const response = new DeferredResponse();
      responses.push(response);
      return response.promise;
    };
    const followUps = (): number => context.methods.filter(t => t === pullRequestMethod || t === avatarMethod).length;
    context.answerModule(pullRequestsMethod, () => new HostItemList(numbers.map(t => pullOf(t, ReferenceState.Open,
      HostChanges.uncounted("feature/greeting", "main", pushed)))).toJson());
    context.answerModule(workItemsMethod, () => listOf(...numbers.map(t => itemOf(t, "Active", `person${String(t)}@example.com`))));
    context.answerModule(pullRequestMethod, holdNext).answerModule(avatarMethod, holdNext);
    for (const number of numbers) {
      show(pullOf(number));
      show(itemOf(number));
    }

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const started = [followUps()];
    responses[0]?.reject(new RangeError("Unexpected."));
    await settleAsync();
    started.push(followUps());
    renewal.stop();
    for (const response of responses)
      response.reject(new RangeError("Unexpected."));
    await settleAsync();
    started.push(followUps());

    expect(started).toEqual([4, 5, 5]);
  });

  it("keeps an assignee's picture, and reads the new one's once a work item is assigned to another person", async () => {
    const other = "data:image/png;base64,R0lGODlhAQABAAAAACw=";
    const chip = show(itemOf(1));
    context.answerModule(avatarMethod, () => new HostAvatar(other).toJson());

    vi.advanceTimersByTime(minute);
    await focusAsync();
    const kept = [chip.item()?.author?.image, context.methods.includes(avatarMethod)];
    context.answerModule(workItemsMethod, () => listOf(itemOf(1, "Closed", "octocat@example.com")));
    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([kept, chip.item()?.author?.name, chip.item()?.author?.image]).toEqual([[avatar, false], "octocat@example.com", other]);
  });

  it("renews a work item's card with and without its action from one read", async () => {
    const chip = show(itemOf(1));
    const plain = remember(linkOf(itemUrl(1)).withoutAction(), itemOf(1));

    vi.advanceTimersByTime(minute);
    await focusAsync();

    expect([stateOf(chip), stateOf(plain), chip.item()?.action?.label ?? null, plain.item()?.action ?? null, itemsAsked().length])
      .toEqual(["Closed", "Closed", "Create a branch", null, 1]);
  });

  it("changes nothing for a chip whose read stopped meanwhile", async () => {
    const items = new DeferredResponse();
    const pulls = new DeferredResponse();
    context.answerModule(workItemsMethod, () => items.promise).answerModule(pullRequestsMethod, () => pulls.promise);
    const chips = [show(itemOf(1)), show(pullOf(7))];

    vi.advanceTimersByTime(minute);
    await focusAsync();
    for (const chip of chips)
      chip.stop();
    items.resolve(listOf(itemOf(1, "Closed")));
    pulls.resolve(new HostItemList([pullOf(7, ReferenceState.Merged)]).toJson());
    await settleAsync();

    expect(chips.map(t => t.item() === t.pending)).toEqual([true, true]);
  });

  it("reads nothing more once it's stopped, also while it looks for the chips in view", async () => {
    show(itemOf(1));

    vi.advanceTimersByTime(minute);
    window.dispatchEvent(new Event("focus"));
    renewal.stop();
    await settleAsync();
    await focusAsync();

    expect(context.requests).toEqual([]);
  });
});
