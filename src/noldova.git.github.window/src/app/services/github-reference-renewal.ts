/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostActivityReference, HostBranch, HostItemList, type HostReference, HostReferenceList, HostRun,
  ReferenceKind } from "@noldova/git.hosting.protocol";
import { GitChipsInView } from "@noldova/git.window";

import { GitHubReferenceLink } from "../models/github-reference-link.ts";
import type { GitHubReferenceRead } from "../models/github-reference-read.ts";
import { Resources } from "../../resources.ts";
import { GitHubReferenceLinks } from "./github-reference-links.ts";

export class GitHubReferenceRenewal {
  private readonly context: IWindowPartContext;
  private readonly reads: ReadonlyMap<string, GitHubReferenceRead>;
  private readonly changed: Set<string> = new Set();
  private readonly focused: () => void;
  private readonly unlisten: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined = undefined;
  private isFocusWaiting: boolean = false;
  private isRunning: boolean = false;
  private isStopped: boolean = false;

  public constructor(context: IWindowPartContext, reads: ReadonlyMap<string, GitHubReferenceRead>) {
    this.context = context;
    this.reads = reads;
    this.focused = () => {
      this.isFocusWaiting = true;
      void this.renewAsync();
    };
    window.addEventListener("focus", this.focused);
    this.unlisten = context.onEvent(GitHubNames.pullRequestsChangedEvent, t => this.hear(t));
  }

  public stop(): void {
    this.isStopped = true;
    window.removeEventListener("focus", this.focused);
    this.unlisten();
    clearTimeout(this.timer);
  }

  private hear(payload: JsonValue): void {
    for (const reference of HostReferenceList.fromJson(payload).references) {
      const key: string = GitHubReferenceLink.readKeyOf(reference);
      if (this.reads.get(key)?.canChange === true)
        this.changed.add(key);
    }
    this.plan();
  }

  private plan(): void {
    clearTimeout(this.timer);
    const due: readonly number[] = [...this.changed].map(t => this.dueAtOf(t));
    if (due.length === 0 || this.isRunning || this.isStopped)
      return;
    this.timer = setTimeout(() => void this.renewAsync(), Math.max(0, Math.min(...due) - Date.now()));
  }

  private dueAtOf(key: string): number {
    return this.reads.get(key)?.dueAt ?? 0;
  }

  private async renewAsync(): Promise<void> {
    if (this.isRunning)
      return;
    this.isRunning = true;
    try {
      const urls: readonly string[] = await GitChipsInView.readAsync();
      if (!this.isStopped)
        await this.readAsync(this.takeDue(urls));
    }
    finally {
      this.isRunning = false;
    }
    if (this.isFocusWaiting && !this.isStopped)
      await this.renewAsync();
    else
      this.plan();
  }

  private takeDue(urls: readonly string[]): readonly GitHubReferenceRead[] {
    const now: number = Date.now();
    const isFocused: boolean = this.isFocusWaiting;
    const changed: ReadonlySet<string> = new Set([...this.changed].filter(t => this.dueAtOf(t) <= now));
    this.isFocusWaiting = false;
    for (const key of changed)
      this.changed.delete(key);
    return this.dueOf(urls, now).filter(t => isFocused || changed.has(t.key));
  }

  private dueOf(urls: readonly string[], now: number): readonly GitHubReferenceRead[] {
    const keys: ReadonlySet<string> = new Set(urls.map(t => GitHubReferenceLinks.ofAnyServer(t)).filter(t => !Object.isNull(t)).map(t => t.key));
    return [...this.reads.values()].filter(t => keys.has(t.key) && t.canChange && t.dueAt <= now).toSorted((a, b) => a.dueAt - b.dueAt);
  }

  private async readAsync(due: readonly GitHubReferenceRead[]): Promise<void> {
    const items: Map<string, GitHubReferenceRead> = new Map();
    const references: HostReference[] = [];
    const activities: Promise<void>[] = [];
    for (const read of due) {
      const { reference } = read;
      if (reference instanceof HostActivityReference) {
        if (activities.length < Resources.gitHubActivityRenewalLimit)
          activities.push(this.attemptAsync(() => this.readActivityAsync(reference, read)));
        continue;
      }
      items.set(read.key, read);
      references.push(reference);
    }
    await Promise.all([...activities, ...references.length > 0 ? [this.attemptAsync(() => this.readItemsAsync(references, items))] : []]);
  }

  private async readItemsAsync(references: readonly HostReference[], reads: ReadonlyMap<string, GitHubReferenceRead>): Promise<void> {
    for (const read of reads.values())
      read.startRenewal();
    const answer: JsonValue = await this.context.requestAsync(GitHubNames.readReferencesMethod, new HostReferenceList(references).toJson());
    for (const item of HostItemList.fromJson(answer).items)
      reads.get(GitHubReferenceLink.readKeyOf(item.reference))?.renew(item);
  }

  private async readActivityAsync(reference: HostActivityReference, read: GitHubReferenceRead): Promise<void> {
    read.startRenewal();
    if (reference.kind === ReferenceKind.Branch) {
      const branch: JsonValue = await this.context.requestAsync(GitHubNames.readBranchMethod, reference.toJson());
      if (Object.isNull(branch))
        read.renewAsGone();
      else
        read.renew(HostBranch.fromJson(branch));
      return;
    }
    const answer: JsonValue = await this.context.requestAsync(GitHubNames.readRunMethod, reference.toJson());
    if (!Object.isNull(answer))
      read.renew(HostRun.fromJson(answer));
  }

  private async attemptAsync(read: () => Promise<void>): Promise<void> {
    try {
      await read();
    }
    catch (error) {
      this.context.log(Resources.formatGitHubReferenceRenewalFailed(error instanceof Error ? error.name : typeof error));
    }
  }
}
