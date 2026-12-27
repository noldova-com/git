/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { type HostItem, HostReferenceList, ReferenceState } from "@noldova/git.hosting.protocol";

import type { FollowedPullRequest } from "../models/followed-pull-request.ts";
import { Resources } from "../resources.ts";
import type { AccountSubscriptions } from "./account-subscriptions.ts";
import type { GitHubReferences } from "./github-references.ts";

export class ClosedPlaces {
  private readonly references: GitHubReferences;
  private readonly accounts: ReadonlyMap<string, AccountSubscriptions>;
  private readonly isFollowed: (key: string) => boolean;
  private readonly failed: (error: unknown) => void;
  private readonly noted: Map<string, FollowedPullRequest> = new Map();
  private readonly stopped: AbortController = new AbortController();
  private closedBefore: ReadonlySet<string> = new Set();
  private timer: ReturnType<typeof setTimeout> | undefined = undefined;

  public constructor(references: GitHubReferences, accounts: ReadonlyMap<string, AccountSubscriptions>, isFollowed: (key: string) => boolean,
    failed: (error: unknown) => void) {
    this.references = references;
    this.accounts = accounts;
    this.isFollowed = isFollowed;
    this.failed = failed;
  }

  public note(pullRequest: FollowedPullRequest): void {
    this.noted.set(pullRequest.key, pullRequest);
    this.timer ??= this.wait();
  }

  public stop(): void {
    this.stopped.abort();
    clearTimeout(this.timer);
  }

  public async isClosedAsync(pullRequest: FollowedPullRequest, signal: AbortSignal): Promise<boolean | null> {
    return (await this.readAsync([pullRequest], signal)).get(pullRequest.key) ?? null;
  }

  private wait(): ReturnType<typeof setTimeout> {
    return setTimeout(() => void this.runAsync(), Resources.closedPlacesInterval);
  }

  private async runAsync(): Promise<void> {
    try {
      await this.giveBackAsync();
    }
    catch (error) {
      if (this.stopped.signal.aborted)
        return;
      this.failed(error);
    }
    this.timer = this.noted.size > 0 ? this.wait() : undefined;
  }

  private async giveBackAsync(): Promise<void> {
    const left: FollowedPullRequest[] = [];
    for (const pullRequest of [...this.noted.values()].filter(t => !this.isFollowed(t.key))) {
      if ([...this.accounts.values()].some(t => t.holdsMade(pullRequest.address)))
        left.push(pullRequest);
      else
        this.noted.delete(pullRequest.key);
    }
    const states: ReadonlyMap<string, boolean> = left.length > 0 ? await this.readAsync(left, this.stopped.signal) : new Map();
    const closed: ReadonlySet<string> = new Set([...states].filter(([, isClosed]) => isClosed).map(([key]) => key));
    for (const pullRequest of left.filter(t => closed.has(t.key) && this.closedBefore.has(t.key) && !this.isFollowed(t.key))) {
      for (const account of this.accounts.values())
        account.giveBackMade(pullRequest.address);
    }
    this.closedBefore = closed;
  }

  private async readAsync(pullRequests: readonly FollowedPullRequest[], signal: AbortSignal): Promise<ReadonlyMap<string, boolean>> {
    try {
      const { items } = await this.references.readAsync(new HostReferenceList(pullRequests.map(t => t.reference)), signal);
      const states: Map<string, boolean> = new Map();
      for (const pullRequest of pullRequests) {
        for (const item of items.filter(t => t.reference === pullRequest.reference))
          states.set(pullRequest.key, ClosedPlaces.isClosed(item));
      }
      return states;
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      return new Map();
    }
  }

  private static isClosed(item: HostItem): boolean {
    return item.state === ReferenceState.Merged || item.state === ReferenceState.Closed;
  }
}
