/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { RuntimeRequestException, type WindowException } from "@noldova/desktop.window";
import { type BranchPullRequest, CheckState, HostingNames } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class CheckPoll {
  private readonly element: HTMLElement;
  private readonly focused: () => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private read: (() => void) | null = null;
  private readAt: number = 0;

  public constructor(element: HTMLElement) {
    this.element = element;
    this.focused = () => {
      if (Date.now() - this.readAt >= Resources.checkPollInterval)
        this.read?.();
    };
    window.addEventListener("focus", this.focused);
  }

  public follow(read: () => void): void {
    this.read = read;
  }

  public stop(): void {
    this.read = null;
    this.clearTimer();
  }

  public dispose(): void {
    window.removeEventListener("focus", this.focused);
    this.stop();
  }

  public reading(): void {
    this.readAt = Date.now();
    this.clearTimer();
  }

  public answered(answer: BranchPullRequest): void {
    if (CheckPoll.isPending(answer))
      this.waitFor(CheckPoll.delay());
  }

  public failed(shown: BranchPullRequest, error: WindowException): void {
    if (CheckPoll.isPending(shown))
      this.waitFor(Math.max(CheckPoll.delay(), CheckPoll.limitedUntilOf(error) - Date.now()));
  }

  private waitFor(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.element.isConnected)
        this.read?.();
      else
        this.waitFor(CheckPoll.delay());
    }, delay);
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
    const until = error instanceof RuntimeRequestException ? error.details?.[HostingNames.rateLimitedUntilDetail] : undefined;
    return Object.isNumber(until) && Number.isSafeInteger(until) ? until : 0;
  }

  private static delay(): number {
    return document.hasFocus() ? Resources.checkPollInterval : Resources.backgroundCheckPollInterval;
  }
}
