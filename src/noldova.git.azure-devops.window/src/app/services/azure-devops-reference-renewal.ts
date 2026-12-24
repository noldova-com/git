/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { HostItem, HostItemList, HostReference, HostReferenceList, HostWorkItem, HostWorkItemList, WorkItemScope, WorkItemsQuery }
  from "@noldova/git.hosting.protocol";
import { GitChipsInView } from "@noldova/git.window";

import { Resources } from "../../resources.ts";
import type { AzureDevOpsReferenceAnswer } from "../models/azure-devops-reference-answer.ts";
import type { AzureDevOpsReferenceLink } from "../models/azure-devops-reference-link.ts";
import type { AzureDevOpsReferenceRead } from "../models/azure-devops-reference-read.ts";
import { ReadQueue } from "../models/read-queue.ts";
import type { AzureDevOpsReferenceAnswers } from "./azure-devops-reference-answers.ts";

export class AzureDevOpsReferenceRenewal {
  private readonly context: IWindowPartContext;
  private readonly reads: ReadonlyMap<string, AzureDevOpsReferenceRead>;
  private readonly answers: AzureDevOpsReferenceAnswers;
  private readonly linkOf: (url: string) => AzureDevOpsReferenceLink | null;
  private readonly focused: () => void;
  private readonly followUps: ReadQueue = new ReadQueue(Resources.referenceReadLimit);
  private isFocusWaiting: boolean = false;
  private isRunning: boolean = false;
  private isStopped: boolean = false;

  public constructor(context: IWindowPartContext, reads: ReadonlyMap<string, AzureDevOpsReferenceRead>, answers: AzureDevOpsReferenceAnswers,
    linkOf: (url: string) => AzureDevOpsReferenceLink | null) {
    this.context = context;
    this.reads = reads;
    this.answers = answers;
    this.linkOf = linkOf;
    this.focused = () => {
      this.isFocusWaiting = true;
      void this.renewAsync();
    };
    window.addEventListener("focus", this.focused);
  }

  public stop(): void {
    this.isStopped = true;
    window.removeEventListener("focus", this.focused);
  }

  private async renewAsync(): Promise<void> {
    if (this.isRunning)
      return;
    this.isRunning = true;
    try {
      while (this.isFocusWaiting && !this.isStopped) {
        this.isFocusWaiting = false;
        const urls: readonly string[] = await GitChipsInView.readAsync();
        if (!this.isStopped)
          await this.readAsync(this.dueOf(urls));
      }
    }
    finally {
      this.isRunning = false;
    }
  }

  private dueOf(urls: readonly string[]): readonly AzureDevOpsReferenceRead[] {
    const now: number = Date.now();
    const keys: ReadonlySet<string> = new Set(urls.map(t => this.linkOf(t)).filter(t => !Object.isNull(t)).map(t => t.itemKey));
    return [...this.reads.values()].filter(t => keys.has(t.link.itemKey) && t.canChange && t.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
  }

  private async readAsync(due: readonly AzureDevOpsReferenceRead[]): Promise<void> {
    const items: readonly HostWorkItem[] = due.map(t => t.answer?.item).filter(t => t instanceof HostWorkItem);
    const pulls: readonly AzureDevOpsReferenceRead[] = due.filter(t => t.link.query instanceof HostReference);
    const keys: ReadonlySet<string> = new Set([...new Set(pulls.map(t => t.link.itemKey))].slice(0, Resources.pullRequestRenewalLimit));
    await Promise.all([
      ...[...new Set(items.map(t => t.organization))].map(organization => this.attemptAsync(() => this.readWorkItemsAsync(organization,
        items.filter(t => t.organization === organization), due))),
      ...keys.size > 0 ? [this.attemptAsync(() => this.readPullRequestsAsync(pulls.filter(t => keys.has(t.link.itemKey))))] : []
    ]);
  }

  private async readWorkItemsAsync(organization: string, items: readonly HostWorkItem[], due: readonly AzureDevOpsReferenceRead[]): Promise<void> {
    for (const { project } of items.slice(0, 1)) {
      const keys: ReadonlySet<string> = new Set(items.map(t => Resources.formatWorkItemKey(organization, t.id)));
      const reads: readonly AzureDevOpsReferenceRead[] = due.filter(t => keys.has(t.link.itemKey));
      for (const read of reads)
        read.startRenewal();
      const list: HostWorkItemList = HostWorkItemList.fromJson(await this.context.requestAsync(AzureDevOpsNames.readWorkItemsMethod,
        new WorkItemsQuery(AzureDevOpsNames.moduleId, organization, project, WorkItemScope.Ids, [...new Set(items.map(t => t.id))]).toJson()));
      await Promise.all(list.items.map(({ item }) => this.renewWorkItemAsync(item,
        reads.filter(t => t.link.itemKey === Resources.formatWorkItemKey(item.organization, item.id)))));
    }
  }

  private async renewWorkItemAsync(item: HostWorkItem, reads: readonly AzureDevOpsReferenceRead[]): Promise<void> {
    if (reads.some(t => t.answer?.hasSameAssignee(item) === false))
      await this.followUpAsync(async () => {
        const avatar: string | null = await this.answers.avatarOfAsync(item.organization, item.assignee);
        this.renewAnswers(reads, t => t.with(item, avatar));
      });
    else
      this.renewAnswers(reads, t => t.with(item));
  }

  private renewAnswers(reads: readonly AzureDevOpsReferenceRead[], change: (answer: AzureDevOpsReferenceAnswer) => AzureDevOpsReferenceAnswer): void {
    for (const read of reads) {
      const { answer } = read;
      if (!Object.isNull(answer))
        read.renew(change(answer));
    }
  }

  private async readPullRequestsAsync(reads: readonly AzureDevOpsReferenceRead[]): Promise<void> {
    const references: Map<string, HostReference> = new Map();
    for (const read of reads)
      read.startRenewal();
    for (const reference of reads.map(t => t.link.query).filter(t => t instanceof HostReference))
      references.set(Resources.formatPullRequestKey(reference.owner, reference.repository, reference.number), reference);
    const list: HostItemList = HostItemList.fromJson(await this.context.requestAsync(AzureDevOpsNames.readReferencesMethod,
      new HostReferenceList([...references.values()]).toJson()));
    await Promise.all(list.items.flatMap(item => {
      const key: string = Resources.formatPullRequestKey(item.reference.owner, item.reference.repository, item.reference.number);
      return reads.filter(t => t.link.itemKey === key).map(t => this.renewPullRequestAsync(item, t));
    }));
  }

  private async renewPullRequestAsync(item: HostItem, read: AzureDevOpsReferenceRead): Promise<void> {
    const { answer } = read;
    if (Object.isNull(answer) || !(answer.item instanceof HostItem))
      return;
    const hasSameCommit: boolean = answer.hasSameCommit(item);
    read.renew(answer.with(new HostItem(item.reference, item.kind, item.state, item.title, item.url, item.author, item.createdAt, item.closedAt, item.comments,
      answer.item.changes)), !hasSameCommit);
    if (hasSameCommit)
      return;
    await this.followUpAsync(async () => {
      const counted: AzureDevOpsReferenceAnswer | null = await this.answers.readAsync(read.link);
      if (!Object.isNull(counted))
        read.renew(counted);
    });
  }

  private followUpAsync(read: () => Promise<void>): Promise<void> {
    return new Promise(resolve => this.followUps.add(() => this.attemptAsync(async () => {
      if (!this.isStopped)
        await read();
    }).then(resolve)));
  }

  private async attemptAsync(read: () => Promise<void>): Promise<void> {
    try {
      await read();
    }
    catch (error) {
      this.context.log(Resources.formatReferenceRenewalFailed(error instanceof Error ? error.name : typeof error));
    }
  }
}
