/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, ElementRef, inject, type Signal, untracked } from "@angular/core";
import "@noldova/context.core";
import { RuntimeRequestException, type WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { type BranchPullRequest, CheckState, HostingNames } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class CheckPoll {
  private readonly element: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly isShown: Signal<boolean> = inject(WindowPartTokens.shown);
  private readonly focused: () => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private read: ((isFresh: boolean) => Promise<void>) | null = null;
  private readAt: number = 0;
  private limitedUntil: number = 0;
  private isDue: boolean = false;
  private isReading: boolean = false;
  private isMissed: boolean = false;

  public constructor() {
    this.focused = () => {
      const now: number = Date.now();
      if (now - this.readAt >= Resources.checkPollInterval && now >= this.limitedUntil && this.isShown())
        this.readAgain();
    };
    window.addEventListener("focus", this.focused);
    effect(() => {
      if (this.isShown() && untracked(() => this.isDue))
        untracked(() => this.readAgain());
    });
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener("focus", this.focused);
      this.stop();
    });
  }

  public follow(read: (isFresh: boolean) => Promise<WindowException | null>, shown: () => BranchPullRequest | null, isLive: () => boolean = () => false): void {
    this.start(read, () => {
      const answer: BranchPullRequest | null = shown();
      return !Object.isNull(answer) && CheckPoll.isPending(answer);
    }, isLive);
  }

  public followWhile(read: (isFresh: boolean) => Promise<WindowException | null>, isPending: () => boolean): void {
    this.start(read, isPending, null);
  }

  public refresh(): void {
    const limit: number = this.limitedUntil - Date.now();
    if (this.isReading)
      this.isMissed = true;
    else if (limit > 0 && !Object.isNull(this.read))
      this.waitFor(limit);
    else if (this.isShown())
      this.readAgain();
    else
      this.isDue = !Object.isNull(this.read);
  }

  public stop(): void {
    this.read = null;
    this.isDue = false;
    this.isReading = false;
    this.isMissed = false;
    this.clearTimer();
  }

  private start(read: (isFresh: boolean) => Promise<WindowException | null>, isPending: () => boolean, isLive: (() => boolean) | null): void {
    this.stop();
    const following = async (isFresh: boolean): Promise<void> => {
      this.readAt = Date.now();
      this.isDue = false;
      this.isMissed = false;
      this.isReading = true;
      this.clearTimer();
      let failure: WindowException | null;
      try {
        failure = await read(isFresh);
      }
      finally {
        if (this.read === following)
          this.isReading = false;
      }
      if (this.read !== following)
        return;
      this.limitedUntil = Object.isNull(failure) ? 0 : CheckPoll.limitedUntilOf(failure);
      if (isPending())
        this.waitFor(Math.max(CheckPoll.delay(), this.limitedUntil - Date.now()));
      else if (!Object.isNull(isLive))
        this.waitSteadily(isLive);
      if (this.isMissed)
        this.refresh();
    };
    this.read = following;
    void following(false);
  }

  private readAgain(): void {
    if (!Object.isNull(this.read))
      void this.read(true);
  }

  private waitFor(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.isShown())
        this.isDue = true;
      else if (this.element.isConnected)
        this.readAgain();
      else
        this.waitFor(CheckPoll.delay());
    }, delay);
  }

  private waitSteadily(isLive: () => boolean): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!document.hasFocus() || !this.isShown())
        this.isDue = true;
      else if (this.element.isConnected && !isLive())
        this.readAgain();
      else
        this.waitSteadily(isLive);
    }, Math.max(Resources.steadyRefreshInterval, this.limitedUntil - Date.now()));
  }

  private clearTimer(): void {
    if (!Object.isNull(this.timer))
      clearTimeout(this.timer);
    this.timer = null;
  }

  private static isPending(answer: BranchPullRequest): boolean {
    return answer.checks.some(t => t.state === CheckState.Queued || t.state === CheckState.Running);
  }

  private static limitedUntilOf(error: WindowException): number {
    const until: unknown = error instanceof RuntimeRequestException ? error.details?.[HostingNames.rateLimitedUntilDetail] : undefined;
    return Object.isNumber(until) && Number.isSafeInteger(until) ? until : 0;
  }

  private static delay(): number {
    return document.hasFocus() ? Resources.checkPollInterval : Resources.backgroundCheckPollInterval;
  }
}
