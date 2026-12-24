/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, type WritableSignal, signal } from "@angular/core";

import "@noldova/context.core";
import { type HostActivityReference, HostBranch, type HostCommit, HostItem, type HostReference, HostRun, ReferenceState } from "@noldova/git.hosting.protocol";
import type { LinkReference } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import { GitHubReferenceLooks } from "../services/github-reference-looks.ts";
import { GitHubReferenceLink } from "./github-reference-link.ts";

export class GitHubReferenceRead {
  private readonly shown: WritableSignal<LinkReference | null>;
  private attempt: number = 0;
  private answer: HostItem | HostRun | HostCommit | HostBranch | null = null;
  private readAt: number = 0;
  private renewed: number = 0;

  public readonly reference: HostReference | HostActivityReference;
  public readonly pending: LinkReference | null;

  public constructor(reference: HostReference | HostActivityReference, pending: LinkReference | null, isShown: boolean) {
    this.reference = reference;
    this.pending = pending;
    this.shown = signal(isShown ? pending : null);
  }

  public get key(): string {
    return GitHubReferenceLink.readKeyOf(this.reference);
  }

  public get item(): Signal<LinkReference | null> {
    return this.shown.asReadonly();
  }

  public get canChange(): boolean {
    return this.answer instanceof HostItem && this.answer.state !== ReferenceState.Merged
      || this.answer instanceof HostRun && Object.isNull(this.answer.finishedAt) || this.answer instanceof HostBranch;
  }

  public get dueAt(): number {
    return this.readAt + Resources.gitHubReferenceRenewalInterval;
  }

  public showPending(): void {
    if (Object.isNull(this.shown()))
      this.shown.set(this.pending);
  }

  public start(): number {
    this.readAt = Date.now();
    return ++this.attempt;
  }

  public stop(): void {
    this.attempt++;
    this.answer = null;
    this.shown.set(null);
  }

  public show(attempt: number, answer: HostItem | HostRun | HostCommit | HostBranch | null): boolean {
    if (attempt !== this.attempt)
      return false;
    this.answer = answer;
    this.shown.set(Object.isNull(answer) ? null : GitHubReferenceLooks.referenceOf(answer));
    return true;
  }

  public startRenewal(): void {
    this.readAt = Date.now();
    this.renewed = this.attempt;
  }

  public renew(answer: HostItem | HostRun | HostBranch): void {
    if (this.renewed !== this.attempt || Object.isNull(this.answer))
      return;
    const next: HostItem | HostRun | HostBranch = answer instanceof HostItem ? new HostItem(answer.reference, answer.kind, answer.state, answer.title, answer.url,
      this.answer.author, answer.createdAt, answer.closedAt, answer.comments, answer.changes) : answer;
    if (JSON.stringify(next.toJson()) !== JSON.stringify(this.answer.toJson()))
      this.show(this.attempt, next);
  }

  public renewAsGone(): void {
    if (this.renewed === this.attempt)
      this.show(this.attempt, null);
  }
}
