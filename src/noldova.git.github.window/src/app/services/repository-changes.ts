/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import type { HostReference } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import { PullRequestEvents } from "./pull-request-events.ts";

export class RepositoryChanges {
  private readonly counts: Map<string, WritableSignal<number>> = new Map();
  private readonly toldAt: Map<string, number> = new Map();
  private readonly waiting: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private readonly unfollow: () => void;

  public constructor(context: IWindowPartContext) {
    this.unfollow = PullRequestEvents.follow(context, t => this.hear(t));
  }

  public of(host: string, path: string): Signal<number> {
    const key: string = RepositoryChanges.keyOf(host, path);
    let count: WritableSignal<number> | undefined = this.counts.get(key);
    if (Object.isUndefined(count)) {
      count = signal<number>(0);
      this.counts.set(key, count);
    }
    return count;
  }

  public stop(): void {
    this.unfollow();
    for (const timer of this.waiting.values())
      clearTimeout(timer);
    this.waiting.clear();
  }

  private hear(references: readonly HostReference[]): void {
    const changed: ReadonlySet<string> = new Set(references.map(t =>
      RepositoryChanges.keyOf(t.place ?? Resources.gitHubHost, Resources.formatGitHubRepository(t.owner, t.repository))));
    for (const key of changed) {
      if (this.counts.has(key) && !this.waiting.has(key))
        this.plan(key);
    }
  }

  private plan(key: string): void {
    const wait: number = (this.toldAt.get(key) ?? 0) + Resources.repositoryChangeInterval - Date.now();
    if (wait <= 0) {
      this.tell(key);
      return;
    }
    this.waiting.set(key, setTimeout(() => {
      this.waiting.delete(key);
      this.tell(key);
    }, Math.min(wait, Resources.repositoryChangeInterval)));
  }

  private tell(key: string): void {
    this.toldAt.set(key, Date.now());
    this.counts.get(key)?.update(t => t + 1);
  }

  private static keyOf(host: string, path: string): string {
    return Resources.formatRemoteKey(host, path).toLowerCase();
  }
}
