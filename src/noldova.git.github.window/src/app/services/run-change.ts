/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, DestroyRef, inject, PendingTasks, type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { type HostRunDetail, RunAction, RunActionAnswer, RunActionOutcome, type RunActionRequest } from "@noldova/git.hosting.protocol";

import { RunNotice } from "../models/run-notice.ts";
import { Resources } from "../../resources.ts";
import { ChangedRuns } from "./changed-runs.ts";

export class RunChange {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly tasks: PendingTasks = inject(PendingTasks);
  private readonly shownNotice: WritableSignal<RunNotice | null> = signal<RunNotice | null>(null);
  private readonly sent: WritableSignal<RunActionRequest | null> = signal<RunActionRequest | null>(null);
  private readonly follow: () => void;
  private readonly refresh: () => void;
  private awaitedUntil: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined = undefined;

  public readonly notice: Signal<RunNotice | null> = this.shownNotice.asReadonly();
  public readonly isBusy: Signal<boolean> = computed(() => !Object.isNull(this.sent()));

  public constructor(follow: () => void, refresh: () => void) {
    this.follow = follow;
    this.refresh = refresh;
    inject(DestroyRef).onDestroy(() => this.reset());
  }

  public async sendAsync(request: RunActionRequest): Promise<void> {
    if (this.isBusy())
      return;
    const done = this.tasks.add();
    this.sent.set(request);
    this.shownNotice.set(null);
    try {
      const answer: RunActionAnswer | null = await this.askAsync(request);
      if (this.sent() === request)
        this.take(answer);
    }
    catch (error) {
      if (this.sent() === request)
        this.sent.set(null);
      throw error;
    }
    finally {
      done();
    }
  }

  public isAwaitedIn(detail: HostRunDetail): boolean {
    const sent: RunActionRequest | null = this.sent();
    if (Object.isNull(sent) || Object.isNull(this.awaitedUntil))
      return false;
    const isSeen: boolean = detail.attempt > sent.attempt || sent.action === RunAction.Cancel && !Object.isNull(detail.run.finishedAt);
    if (!isSeen && Date.now() < this.awaitedUntil)
      return true;
    this.settle();
    if (isSeen)
      this.shownNotice.set(null);
    ChangedRuns.add(this.context, sent.run);
    return false;
  }

  public endWithoutRun(): void {
    if (Object.isNull(this.awaitedUntil))
      return;
    this.settle();
    this.shownNotice.set(new RunNotice(Resources.runGone, true));
  }

  public dismiss(): void {
    this.shownNotice.set(null);
  }

  public reset(): void {
    this.settle();
    this.shownNotice.set(null);
  }

  private async askAsync(request: RunActionRequest): Promise<RunActionAnswer | null> {
    try {
      const answer = await this.context.requestAsync(GitHubNames.changeRunMethod, request.toJson());
      return Object.isNull(answer) ? null : RunActionAnswer.fromJson(answer);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.changeRunMethod, String(error)));
      return new RunActionAnswer(RunActionOutcome.Unanswered);
    }
  }

  private take(answer: RunActionAnswer | null): void {
    this.shownNotice.set(RunChange.noticeOf(answer));
    if (answer?.outcome === RunActionOutcome.Accepted || answer?.outcome === RunActionOutcome.Unanswered) {
      this.awaitedUntil = Date.now() + Resources.runChangeLimit;
      this.timer = setTimeout(this.refresh, Resources.runChangeDelay);
    }
    else
      this.settle();
    this.follow();
  }

  private settle(): void {
    clearTimeout(this.timer);
    this.awaitedUntil = null;
    this.sent.set(null);
  }

  private static noticeOf(answer: RunActionAnswer | null): RunNotice | null {
    if (Object.isNull(answer))
      return new RunNotice(Resources.runNotSent, true);
    switch (answer.outcome) {
      case RunActionOutcome.Accepted:
        return null;
      case RunActionOutcome.Changed:
        return new RunNotice(Resources.runChanged, false);
      case RunActionOutcome.Refused:
        return new RunNotice(Object.isNull(answer.reason) ? Resources.runRefused : Resources.formatRunRefused(answer.reason), true);
      case RunActionOutcome.Unanswered:
        return new RunNotice(Resources.runUnanswered, true);
    }
  }
}
