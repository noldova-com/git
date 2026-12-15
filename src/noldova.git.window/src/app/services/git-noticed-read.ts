/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { HostEventKey, IHostEventsListener } from "@noldova/git.hosting.protocol";

import type { GitReadPace } from "../models/git-read-pace.ts";
import { Resources } from "../../resources.ts";
import { GitHostEvents } from "./git-host-events.ts";

export class GitNoticedRead implements IHostEventsListener {
  private readonly host: string;
  private readonly path: string;
  private readonly pace: GitReadPace;
  private readonly concerns: (key: HostEventKey) => boolean;
  private readonly readAsync: (isNamed: boolean) => Promise<void>;
  private startedAt: readonly number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private isReading: boolean = false;
  private isAsked: boolean = false;
  private isNamed: boolean = false;

  public constructor(host: string, path: string, pace: GitReadPace, concerns: (key: HostEventKey) => boolean,
    readAsync: (isNamed: boolean) => Promise<void>) {
    this.host = host;
    this.path = path;
    this.pace = pace;
    this.concerns = concerns;
    this.readAsync = readAsync;
  }

  public get isCovered(): boolean {
    return GitHostEvents.shared.covers(this.host, this.path);
  }

  public start(): void {
    GitHostEvents.shared.watch(this.host, this.path, this);
  }

  public stop(): void {
    this.isAsked = false;
    this.isNamed = false;
    GitHostEvents.shared.unwatch(this.host, this.path, this);
    if (!Object.isNull(this.timer))
      clearTimeout(this.timer);
    this.timer = null;
  }

  public noticed(key: HostEventKey): void {
    if (!this.concerns(key))
      return;
    this.isNamed = true;
    this.ask();
  }

  public covered(_host: string, _path: string): void {
    this.ask();
  }

  private ask(): void {
    if (this.isReading)
      this.isAsked = true;
    else if (Object.isNull(this.timer))
      this.timer = setTimeout(() => void this.runAsync(), this.delay());
  }

  private delay(): number {
    const now: number = Date.now();
    this.startedAt = this.startedAt.filter(t => now - t < this.pace.milliseconds);
    const first: number | undefined = this.startedAt[0];
    return Object.isUndefined(first) || this.startedAt.length < this.pace.reads ? Resources.noticeJoinDelay
      : Math.max(Resources.noticeJoinDelay, first + this.pace.milliseconds - now);
  }

  private async runAsync(): Promise<void> {
    const isNamed: boolean = this.isNamed;
    this.timer = null;
    this.isNamed = false;
    this.startedAt = [...this.startedAt, Date.now()];
    this.isReading = true;
    try {
      await this.readAsync(isNamed);
    }
    finally {
      this.isReading = false;
      if (this.isAsked) {
        this.isAsked = false;
        this.ask();
      }
    }
  }
}
