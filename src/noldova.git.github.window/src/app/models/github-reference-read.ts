/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, type WritableSignal, signal } from "@angular/core";

import "@noldova/context.core";
import type { HostActivityReference, HostReference } from "@noldova/git.hosting.protocol";
import type { LinkReference } from "@noldova/ui.components.angular";

export class GitHubReferenceRead {
  private readonly shown: WritableSignal<LinkReference | null>;
  private attempt: number = 0;
  private isAnswered: boolean = false;
  private canChangeAnswer: boolean = true;

  public readonly reference: HostReference | HostActivityReference;
  public readonly pending: LinkReference;

  public constructor(reference: HostReference | HostActivityReference, pending: LinkReference, isShown: boolean) {
    this.reference = reference;
    this.pending = pending;
    this.shown = signal(isShown ? pending : null);
  }

  public get item(): Signal<LinkReference | null> {
    return this.shown.asReadonly();
  }

  public get canChange(): boolean {
    return this.canChangeAnswer;
  }

  public start(): number {
    if (Object.isNull(this.shown()))
      this.shown.set(this.pending);
    return ++this.attempt;
  }

  public stop(): void {
    this.attempt++;
    this.isAnswered = false;
    this.canChangeAnswer = true;
    this.shown.set(null);
  }

  public show(attempt: number, item: LinkReference | null, canChange: boolean = true): boolean {
    if (attempt !== this.attempt)
      return false;
    this.isAnswered = true;
    this.canChangeAnswer = canChange;
    this.shown.set(item);
    return true;
  }

  public fail(attempt: number): boolean {
    if (attempt !== this.attempt)
      return false;
    if (!this.isAnswered)
      this.shown.set(null);
    return true;
  }
}
