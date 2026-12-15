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
import { type BranchPullRequest, CheckState, type HostEventKey, HostEventKind, HostingNames, type HostItem, ReferenceState, type RepositoryQuery }
  from "@noldova/git.hosting.protocol";

import { GitReadPace } from "../models/git-read-pace.ts";
import { Resources } from "../../resources.ts";
import { GitNoticedRead } from "./git-noticed-read.ts";

export class CheckPoll {
  private readonly element: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly isShown: Signal<boolean> = inject(WindowPartTokens.shown);
  private readonly focused: () => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private read: ((isFresh: boolean) => Promise<void>) | null = null;
  private running: Promise<void> | null = null;
  private noticed: GitNoticedRead | null = null;
  private readAt: number = 0;
  private limitedUntil: number = 0;
  private isDue: boolean = false;
  private isOwed: boolean = false;

  public constructor() {
    this.focused = () => {
      const now: number = Date.now();
      if (now - this.readAt >= Resources.checkPollInterval && now >= this.limitedUntil && this.isShown() && Object.isNull(this.running))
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

  public follow(read: (isFresh: boolean) => Promise<WindowException | null>, shown: () => BranchPullRequest | null,
    place: RepositoryQuery | null = null, commit: string | null = null): void {
    this.stop();
    const following = async (isFresh: boolean): Promise<void> => {
      this.readAt = Date.now();
      this.isDue = false;
      this.isOwed = false;
      this.clearTimer();
      const failure: WindowException | null = await read(isFresh);
      if (this.read !== following)
        return;
      this.limitedUntil = Object.isNull(failure) ? 0 : CheckPoll.limitedUntilOf(failure);
      const answer: BranchPullRequest | null = shown();
      if (!Object.isNull(answer) && CheckPoll.isPending(answer))
        this.waitFor(Math.max(CheckPoll.delay(), this.limitedUntil - Date.now()));
    };
    this.read = following;
    this.start(false);
    if (Object.isNull(place))
      return;
    this.noticed = new GitNoticedRead(place.host, place.path, GitReadPace.item, key => CheckPoll.concerns(key, shown(), commit), () => this.readNoticedAsync());
    this.noticed.start();
  }

  public stop(): void {
    this.noticed?.stop();
    this.noticed = null;
    this.running = null;
    this.read = null;
    this.isDue = false;
    this.isOwed = false;
    this.clearTimer();
  }

  private readAgain(): void {
    this.start(true);
  }

  private start(isFresh: boolean): void {
    if (Object.isNull(this.read))
      return;
    const running: Promise<void> = this.read(isFresh).finally(() => {
      if (this.running === running)
        this.running = null;
    });
    this.running = running;
  }

  private async readNoticedAsync(): Promise<void> {
    const read: ((isFresh: boolean) => Promise<void>) | null = this.read;
    await this.running;
    if (this.read !== read)
      return;
    const limited: number = this.limitedUntil - Date.now();
    if (!this.isShown())
      this.isDue = true;
    else if (limited > 0 || !this.element.isConnected) {
      this.isOwed = true;
      this.waitFor(Math.max(CheckPoll.delay(), limited));
    }
    else {
      this.readAgain();
      await this.running;
    }
  }

  private waitFor(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.isShown())
        this.isDue = true;
      else if (this.element.isConnected && (this.isOwed || Date.now() - this.readAt >= this.shortestWait()))
        this.readAgain();
      else
        this.waitFor(CheckPoll.delay());
    }, delay);
  }

  private shortestWait(): number {
    return this.noticed?.isCovered === true ? Resources.coveredCheckPollInterval : 0;
  }

  private clearTimer(): void {
    if (!Object.isNull(this.timer))
      clearTimeout(this.timer);
    this.timer = null;
  }

  private static concerns(key: HostEventKey, answer: BranchPullRequest | null, commit: string | null): boolean {
    const pullRequest: HostItem | null = answer?.pullRequest ?? null;
    switch (key.kind) {
      case HostEventKind.PullRequest:
        return Object.isNull(pullRequest) || key.pullRequest === pullRequest.reference.number
          || pullRequest.state === ReferenceState.Merged || pullRequest.state === ReferenceState.Closed;
      case HostEventKind.Reviews:
        return key.pullRequest === pullRequest?.reference.number;
      case HostEventKind.Checks:
        return !Object.isNull(pullRequest) && (Object.isNull(key.commit) || key.commit === (commit ?? pullRequest.changes?.headCommit));
      default:
        return false;
    }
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
