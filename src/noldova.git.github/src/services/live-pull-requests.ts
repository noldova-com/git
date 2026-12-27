/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";
import type { HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import type { FollowedPullRequest } from "../models/followed-pull-request.ts";
import { PullRequestFollower } from "../models/pull-request-follower.ts";
import { Resources } from "../resources.ts";
import { AccountSubscriptions } from "./account-subscriptions.ts";
import { ClosedPlaces } from "./closed-places.ts";
import type { GitHubApi } from "./github-api.ts";
import type { GitHubEvents } from "./github-events.ts";
import type { GitHubReferences } from "./github-references.ts";
import { LivePullRequest } from "./live-pull-request.ts";
import { LiveState } from "./live-state.ts";

export class LivePullRequests {
  private readonly events: GitHubEvents;
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;
  private readonly log: IModuleLog;
  private readonly publishChanged: (connection: number, window: number | null, references: HostReferenceList) => void;
  private readonly publishLive: (connection: number, window: number | null, references: HostReferenceList) => void;
  private readonly followers: Map<string, PullRequestFollower> = new Map();
  private readonly entries: Map<string, LivePullRequest> = new Map();
  private readonly accounts: Map<string, AccountSubscriptions> = new Map();
  private readonly closedPlaces: ClosedPlaces;
  private readonly openedBy: Map<string, string> = new Map();
  private opened: string | null = null;
  private readonly changedKeys: Set<string> = new Set();
  private isLiveChanged: boolean = false;
  private isClosed: boolean = false;
  private tellAt: number = Infinity;
  private telling: ReturnType<typeof setTimeout> | undefined = undefined;
  private releasing: ReturnType<typeof setTimeout> | undefined = undefined;

  public constructor(events: GitHubEvents, api: GitHubApi, tokens: IGitHubTokens, references: GitHubReferences, log: IModuleLog,
    publishChanged: (connection: number, window: number | null, references: HostReferenceList) => void,
    publishLive: (connection: number, window: number | null, references: HostReferenceList) => void) {
    this.events = events;
    this.api = api;
    this.tokens = tokens;
    this.log = log;
    this.publishChanged = publishChanged;
    this.publishLive = publishLive;
    this.closedPlaces = new ClosedPlaces(references, this.accounts, t => this.isShown(t), t => this.log.write(Resources.formatLiveBroken(String(t))));
  }

  public follow(connection: number, window: number | null, follow: PullRequestFollow): HostReferenceList {
    const key: string = JSON.stringify([connection, window, follow.follower]);
    const follower: PullRequestFollower = new PullRequestFollower(connection, window, follow.references, follow.isOpened);
    if (this.isClosed)
      return follower.listOf(() => false);
    this.followers.delete(key);
    if (follower.pullRequests.length > 0)
      this.followers.set(key, follower);
    if (this.openedBy.get(key) !== follower.opened)
      this.openedBy.delete(key);
    if (!Object.isNull(follower.opened))
      this.openedBy.set(key, follower.opened);
    this.plan();
    return follower.listOf(t => this.isLive(t));
  }

  public release(connection: number, window: number | null): void {
    for (const [key, follower] of [...this.followers]) {
      if (follower.connection === connection && (Object.isNull(window) || follower.window === window)) {
        this.followers.delete(key);
        this.openedBy.delete(key);
      }
    }
    this.plan();
  }

  public signInsChanged(): void {
    for (const token of [...this.accounts.keys()]) {
      if (!this.tokens.holds(token)) {
        this.accounts.get(token)?.close();
        this.accounts.delete(token);
      }
    }
    for (const [key, entry] of [...this.entries]) {
      if (entry.isSignedOut)
        this.drop(key, entry);
    }
    this.plan();
    this.accountsChosen();
  }

  public accountsChosen(): void {
    for (const [key, entry] of this.entries)
      this.followAccountAsync(key, entry).catch((error: unknown) => this.log.write(Resources.formatLiveBroken(String(error))));
  }

  public dispose(): void {
    this.isClosed = true;
    clearTimeout(this.telling);
    clearTimeout(this.releasing);
    this.closedPlaces.stop();
    this.followers.clear();
    this.openedBy.clear();
    for (const entry of this.entries.values())
      entry.stop();
    this.entries.clear();
  }

  public async closeAsync(): Promise<void> {
    this.dispose();
    const settled: AbortController = new AbortController();
    const limit: Promise<void> = timers.setTimeout(Resources.giveBackLimit, undefined, { signal: settled.signal }).catch(() => undefined);
    await Promise.race([Promise.all([...this.accounts.values()].map(t => t.settledAsync())), limit]);
    settled.abort();
    for (const account of this.accounts.values())
      account.close();
  }

  private async followAccountAsync(key: string, entry: LivePullRequest): Promise<void> {
    if (!await entry.hasOtherTokenAsync() || this.entries.get(key) !== entry)
      return;
    this.drop(key, entry);
    this.plan();
  }

  private plan(): void {
    if (this.isClosed)
      return;
    const now: number = Date.now();
    this.open([...this.openedBy.values()].at(-1) ?? null);
    const wanted: ReadonlyMap<string, FollowedPullRequest> = this.wantedInOrder();
    for (const [key, entry] of this.entries)
      entry.releasedAt = wanted.has(key) ? null : entry.releasedAt ?? now;
    const lingering: readonly string[] = [...this.entries].filter(([, t]) => !Object.isNull(t.releasedAt) && now - t.releasedAt < Resources.followLinger)
      .map(([key]) => key);
    const kept: readonly string[] = [...wanted.keys(), ...lingering];
    const chosen: ReadonlySet<string> = new Set(kept.filter(t => !this.isAway(t)).slice(0, Resources.maximumLivePullRequests));
    for (const [key, entry] of [...this.entries]) {
      if (chosen.has(key))
        entry.takePlace();
      else if (!entry.isAway || !kept.includes(key))
        this.drop(key, entry);
    }
    for (const [key, pullRequest] of wanted) {
      if (chosen.has(key) && !this.entries.has(key))
        this.start(key, pullRequest);
    }
    clearTimeout(this.releasing);
    const released: readonly number[] = [...this.entries.values()].map(t => t.releasedAt).filter(t => !Object.isNull(t));
    if (released.length > 0)
      this.releasing = setTimeout(() => this.plan(), Math.min(...released) + Resources.followLinger - now);
  }

  private open(opened: string | null): void {
    if (opened === this.opened)
      return;
    this.opened = opened;
    for (const [key, entry] of [...this.entries]) {
      if (key === opened ? entry.isFull : entry.hasExtra)
        this.drop(key, entry);
    }
  }

  private wantedInOrder(): ReadonlyMap<string, FollowedPullRequest> {
    const lists: readonly (readonly FollowedPullRequest[])[] = [...this.followers.values()].map(t => t.pullRequests);
    const first: readonly FollowedPullRequest[] = lists.flatMap(t => t.slice(0, 1));
    const others: FollowedPullRequest[] = [];
    for (let index: number = 1; index < Math.max(0, ...lists.map(t => t.length)); index++)
      others.push(...lists.flatMap(t => t.slice(index, index + 1)));
    const opened: readonly FollowedPullRequest[] = lists.flat().filter(t => t.key === this.opened);
    const ordered: readonly FollowedPullRequest[] = [...opened, ...first, ...others.filter(t => this.hasPlace(t.key)), ...others.filter(t => !this.hasPlace(t.key))];
    const wanted: Map<string, FollowedPullRequest> = new Map();
    for (const pullRequest of ordered) {
      if (!wanted.has(pullRequest.key))
        wanted.set(pullRequest.key, pullRequest);
    }
    return wanted;
  }

  private start(key: string, pullRequest: FollowedPullRequest): void {
    const entry: LivePullRequest = new LivePullRequest(pullRequest, this.events, this.tokens, t => this.subscriptionsOf(t),
      (t, delay) => this.noteChange(t, delay), () => this.noteLive(), () => this.plan(), () => this.opened === key, t => this.closedPlaces.isClosedAsync(pullRequest, t));
    this.entries.set(key, entry);
    this.closedPlaces.note(pullRequest);
    entry.runAsync().catch((error: unknown) => {
      this.log.write(Resources.formatLiveBroken(String(error)));
      this.lose(entry);
    });
  }

  private drop(key: string, entry: LivePullRequest): void {
    this.entries.delete(key);
    this.lose(entry);
  }

  private lose(entry: LivePullRequest): void {
    const wasLive: boolean = entry.isLive;
    entry.stop();
    if (wasLive)
      this.noteLive();
  }

  private subscriptionsOf(token: string): AccountSubscriptions {
    let account: AccountSubscriptions | undefined = this.accounts.get(token);
    if (Object.isUndefined(account)) {
      account = new AccountSubscriptions(this.events, token, t => this.log.write(Resources.formatLiveBroken(String(t))),
        new LiveState(t => this.log.write(t)));
      this.accounts.set(token, account);
    }
    return account;
  }

  private noteChange(pullRequest: FollowedPullRequest, delay: number): void {
    this.api.outdate(pullRequest.repository.host, pullRequest.repository.path);
    this.changedKeys.add(pullRequest.key);
    this.tellWithin(delay);
  }

  private noteLive(): void {
    this.isLiveChanged = true;
    this.tellWithin(Resources.connectionTellDelay);
  }

  private tellWithin(delay: number): void {
    const at: number = Date.now() + delay;
    if (at >= this.tellAt)
      return;
    this.tellAt = at;
    clearTimeout(this.telling);
    this.telling = setTimeout(() => this.tell(), delay);
  }

  private tell(): void {
    this.tellAt = Infinity;
    const changed: ReadonlySet<string> = new Set(this.changedKeys);
    const isLiveChanged: boolean = this.isLiveChanged;
    this.changedKeys.clear();
    this.isLiveChanged = false;
    const windows: Map<string, PullRequestFollower> = new Map();
    for (const follower of this.followers.values())
      windows.set(follower.place, windows.get(follower.place)?.with(follower) ?? follower);
    for (const window of windows.values()) {
      if (isLiveChanged)
        this.publishLive(window.connection, window.window, window.listOf(t => this.isLive(t)));
      const references: HostReferenceList = window.listOf(t => changed.has(t));
      if (references.references.length > 0)
        this.publishChanged(window.connection, window.window, references);
    }
  }

  private isShown(key: string): boolean {
    return this.entries.has(key) || [...this.followers.values()].some(t => t.references.has(key));
  }

  private isAway(key: string): boolean {
    return this.entries.get(key)?.isAway ?? false;
  }

  private hasPlace(key: string): boolean {
    return this.entries.get(key)?.hasPlace ?? false;
  }

  private isLive(key: string): boolean {
    return this.entries.get(key)?.isLive ?? false;
  }
}
