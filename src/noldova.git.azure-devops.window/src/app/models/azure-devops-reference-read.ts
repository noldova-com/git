/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, type WritableSignal, signal } from "@angular/core";

import "@noldova/context.core";
import type { LinkReference } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import { AzureDevOpsReferenceLooks } from "../services/azure-devops-reference-looks.ts";
import type { AzureDevOpsReferenceAnswer } from "./azure-devops-reference-answer.ts";
import type { AzureDevOpsReferenceLink } from "./azure-devops-reference-link.ts";

export class AzureDevOpsReferenceRead {
  private readonly shown: WritableSignal<LinkReference | null>;
  private attempt: number = 0;
  private read: AzureDevOpsReferenceAnswer | null = null;
  private readAt: number = 0;
  private renewed: number = 0;
  private hasOldCounts: boolean = false;

  public readonly link: AzureDevOpsReferenceLink;
  public readonly pending: LinkReference;

  public constructor(link: AzureDevOpsReferenceLink, pending: LinkReference) {
    this.link = link;
    this.pending = pending;
    this.shown = signal(pending);
  }

  public get item(): Signal<LinkReference | null> {
    return this.shown.asReadonly();
  }

  public get answer(): AzureDevOpsReferenceAnswer | null {
    return this.read;
  }

  public get canChange(): boolean {
    return !Object.isNull(this.read) && (this.hasOldCounts || this.read.canChange);
  }

  public get dueAt(): number {
    return this.readAt + Resources.referenceRenewalInterval;
  }

  public showPending(): void {
    if (Object.isNull(this.shown()))
      this.shown.set(this.pending);
  }

  public start(): number {
    this.readAt = Date.now();
    this.hasOldCounts = false;
    return ++this.attempt;
  }

  public stop(): void {
    this.attempt++;
    this.read = null;
    this.shown.set(this.pending);
  }

  public show(attempt: number, answer: AzureDevOpsReferenceAnswer | null): boolean {
    if (attempt !== this.attempt)
      return false;
    this.read = answer;
    this.shown.set(Object.isNull(answer) ? null : AzureDevOpsReferenceLooks.of(answer.item, answer.avatar, this.link.hasAction));
    return true;
  }

  public startRenewal(): void {
    this.readAt = Date.now();
    this.renewed = this.attempt;
  }

  public renew(answer: AzureDevOpsReferenceAnswer, hasOldCounts: boolean = false): void {
    if (this.renewed !== this.attempt)
      return;
    this.hasOldCounts = hasOldCounts;
    if (this.read?.equals(answer) === false)
      this.show(this.attempt, answer);
  }
}
