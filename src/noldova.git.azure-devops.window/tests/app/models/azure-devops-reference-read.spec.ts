/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed } from "@angular/core";
import "@noldova/context.core";
import { HostChanges, HostItem, HostReference, HostWorkItem, HostWorkItemType, ReferenceKind, ReferenceState, WorkItemCategory, WorkItemQuery } from "@noldova/git.hosting.protocol";
import type { LinkReference } from "@noldova/ui.components.angular";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { AzureDevOpsReferenceAnswer } from "../../../src/app/models/azure-devops-reference-answer.ts";
import { AzureDevOpsReferenceLink } from "../../../src/app/models/azure-devops-reference-link.ts";
import { AzureDevOpsReferenceRead } from "../../../src/app/models/azure-devops-reference-read.ts";
import { AzureDevOpsReferenceLooks } from "../../../src/app/services/azure-devops-reference-looks.ts";

const link: AzureDevOpsReferenceLink = new AzureDevOpsReferenceLink(new WorkItemQuery("git-azure-devops", "fabrikam", 42), "fabrikam#42");
const pending: LinkReference = AzureDevOpsReferenceLooks.pendingOf(link);
const workItem: HostWorkItem = new HostWorkItem("git-azure-devops", "fabrikam", "web", 42,
  new HostWorkItemType("Bug", "CC293D", "icon_insect"), "The greeting is cut short", "Active", WorkItemCategory.InProgress,
  "https://dev.azure.com/fabrikam/web/_workitems/edit/42", null, null, null, null);
const answer: AzureDevOpsReferenceAnswer = new AzureDevOpsReferenceAnswer(workItem, null);
const item: LinkReference = AzureDevOpsReferenceLooks.workItemOf(workItem, null);

describe("AzureDevOpsReferenceRead", () => {
  it("shows the pending look until a read shows the item, and holds its link", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    const before: LinkReference | null = read.item();

    const shown: boolean = read.show(read.start(), answer);

    expect([read.link, before, shown, read.item()]).toEqual([link, pending, true, item]);
  });

  it("drops an older read's answer once a newer read started", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    const first: number = read.start();
    const second: number = read.start();

    expect([read.show(first, answer), read.item(), read.show(second, null), read.item()]).toEqual([false, pending, true, null]);
  });

  it("shows the pending look again when asked to after a read found nothing", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    read.show(read.start(), null);

    read.showPending();

    expect(read.item()).toBe(pending);
  });

  it("starts a read while a message is drawn, also after one found nothing, and changes nothing that shows", () => {
    const first = new AzureDevOpsReferenceRead(link, pending);
    const again = new AzureDevOpsReferenceRead(link, pending);
    again.show(again.start(), null);
    const drawn = computed(() => [first.start(), again.start()]);

    expect([drawn(), first.item(), again.item()]).toEqual([[1, 2], pending, null]);
  });

  it("keeps the item shown when a new read starts after one found it", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    read.show(read.start(), answer);
    const before: LinkReference | null = read.item();

    read.showPending();
    read.start();

    expect([read.item() === before, before]).toEqual([true, item]);
  });

  it("goes back to the pending look when stopped, and drops the answer of the read it stopped", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    const attempt: number = read.start();
    read.show(attempt, answer);

    read.stop();

    expect([read.item(), read.show(attempt, answer), read.item()]).toEqual([pending, false, pending]);
  });

  it("draws a work item again only when a renewal changes it or its assignee's picture", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    read.show(read.start(), answer);
    const before: LinkReference | null = read.item();
    const closed: HostWorkItem = HostWorkItem.fromJson({ ...workItem.toJson(), state: "Closed", category: WorkItemCategory.Completed });

    read.startRenewal();
    read.renew(answer.with(HostWorkItem.fromJson(workItem.toJson())));
    const same: LinkReference | null = read.item();
    read.renew(answer.with(closed));
    const changed: string | null = read.item()?.workItemState?.label ?? null;
    read.renew(answer.with(closed, "data:image/png;base64,iVBORw0KGgo="));

    expect([same === before, changed, read.answer?.avatar]).toEqual([true, "Closed", "data:image/png;base64,iVBORw0KGgo="]);
  });

  it("drops a renewal's answer once a newer read started, the read stopped, or nothing is shown", () => {
    const read = new AzureDevOpsReferenceRead(link, pending);
    const renamed: AzureDevOpsReferenceAnswer = answer.with(HostWorkItem.fromJson({ ...workItem.toJson(), title: "The greeting is whole" }));
    const titles: (string | null)[] = [];
    const renew = (): void => {
      read.renew(renamed);
      titles.push(read.item()?.title ?? null);
    };

    read.show(read.start(), answer);
    read.startRenewal();
    const newer: number = read.start();
    renew();
    read.show(newer, null);
    read.startRenewal();
    renew();
    read.show(newer, answer);
    read.startRenewal();
    read.stop();
    renew();

    expect(titles).toEqual(["The greeting is cut short", null, null]);
  });

  it("is due a minute after its last read or renewal, and can change while it shows a work item or a pull request that isn't completed", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_793_000_000_000 });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const read = new AzureDevOpsReferenceRead(link, pending);
    const pullRequestOf = (state: ReferenceState): AzureDevOpsReferenceAnswer => new AzureDevOpsReferenceAnswer(new HostItem(new HostReference("git-azure-devops",
      "fabrikam", "site", 7), ReferenceKind.PullRequest, state, "Fix the greeting", "https://dev.azure.com/fabrikam/web/_git/site/pullrequest/7", null,
      1_793_000_000_000, state === ReferenceState.Open ? null : 1_793_000_000_000, 0, HostChanges.uncounted("feature/greeting", "main",
        "6dcb09b5b57875f334f61aebed695e2e4193db5e")), null);
    const can: boolean[] = [read.canChange];

    const attempt: number = read.start();
    const due: number[] = [read.dueAt];
    vi.setSystemTime(1_793_000_090_000);
    read.startRenewal();
    due.push(read.dueAt);
    for (const shown of [answer, pullRequestOf(ReferenceState.Open), pullRequestOf(ReferenceState.Closed), pullRequestOf(ReferenceState.Merged), null]) {
      read.show(attempt, shown);
      can.push(read.canChange);
    }

    expect([due, can]).toEqual([[1_793_000_060_000, 1_793_000_150_000], [false, true, true, true, false, false]]);
  });
});
