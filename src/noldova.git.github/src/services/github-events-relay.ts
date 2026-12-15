/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException, type JsonObject, JsonReader } from "@noldova/context.json";
import { HostEventKey, HostEventKind, HostingProtocolException } from "@noldova/git.hosting.protocol";

import type { IEventsToken } from "../interfaces/i-events-token.ts";
import type { IRelayListener } from "../interfaces/i-relay-listener.ts";
import type { IRelayLinkOwner } from "../interfaces/i-relay-link-owner.ts";
import type { IRelaySockets } from "../interfaces/i-relay-sockets.ts";
import type { IRelayTimers } from "../interfaces/i-relay-timers.ts";
import type { IRepositoryIds } from "../interfaces/i-repository-ids.ts";
import { RelayLink } from "../models/relay-link.ts";
import { RelayWatch } from "../models/relay-watch.ts";
import { Resources } from "../resources.ts";

export class GitHubEventsRelay implements IRelayLinkOwner {
  private static readonly KINDS: ReadonlyMap<string, HostEventKind> = new Map<string, HostEventKind>([
    [Resources.relayPullRequestKind, HostEventKind.PullRequest],
    [Resources.relayChecksKind, HostEventKind.Checks],
    [Resources.relayReviewsKind, HostEventKind.Reviews],
    [Resources.relayRunKind, HostEventKind.Run],
    [Resources.relayIssueKind, HostEventKind.Issue]
  ]);

  private readonly address: string;
  private readonly sockets: IRelaySockets;
  private readonly token: IEventsToken;
  private readonly ids: IRepositoryIds;
  private readonly timers: IRelayTimers;
  private readonly listener: IRelayListener;
  private readonly log: (message: string) => void;
  private readonly watches: Map<string, RelayWatch> = new Map<string, RelayWatch>();
  private readonly covered: Set<string> = new Set<string>();
  private connecting: AbortController = new AbortController();
  private link: RelayLink | null = null;
  private isConnecting: boolean = false;
  private pendingToken: string | null = null;
  private sentToken: string | null = null;
  private isAuthenticated: boolean = false;
  private attempts: number = 0;
  private stopTimer: (() => void) | null = null;
  private readonly due: Set<RelayWatch> = new Set<RelayWatch>();
  private stopLookup: (() => void) | null = null;

  public constructor(address: string, sockets: IRelaySockets, token: IEventsToken, ids: IRepositoryIds, timers: IRelayTimers, listener: IRelayListener,
    log: (message: string) => void) {
    this.address = address;
    this.sockets = sockets;
    this.token = token;
    this.ids = ids;
    this.timers = timers;
    this.listener = listener;
    this.log = log;
  }

  public covers(path: string): boolean {
    return this.covered.has(path);
  }

  public watch(path: string): void {
    const known: RelayWatch | undefined = this.watches.get(path);
    if (!Object.isUndefined(known)) {
      known.count++;
      return;
    }
    const watch: RelayWatch = new RelayWatch(path);
    this.watches.set(path, watch);
    void this.resolveAsync(watch);
    if (Object.isNull(this.link) && Object.isNull(this.stopTimer) && !this.isConnecting)
      void this.connectAsync(this.connecting.signal);
  }

  public unwatch(path: string): void {
    const watch: RelayWatch | undefined = this.watches.get(path);
    if (Object.isUndefined(watch))
      return;
    watch.count--;
    if (watch.count > 0)
      return;
    watch.end();
    this.watches.delete(path);
    this.due.delete(watch);
    if (this.isAuthenticated && !Object.isNull(watch.id) && this.pathsOf(watch.id).length === 0)
      this.send({ [Resources.relayUnsubscribeField]: { [Resources.relayServerField]: Resources.host, [Resources.relayRepositoriesField]: [watch.id] } });
    if (this.covered.delete(path))
      this.listener.coverageChanged([...this.covered]);
    if (this.watches.size === 0)
      this.stop();
  }

  public stop(): void {
    for (const watch of this.watches.values())
      watch.end();
    this.disconnect();
    this.watches.clear();
  }

  public restart(): void {
    if (this.watches.size === 0)
      return;
    this.disconnect();
    void this.connectAsync(this.connecting.signal);
  }

  public lookAgain(): void {
    this.endLookups();
    this.resolveMissing(this.watches.values());
  }

  public opened(link: RelayLink): void {
    if (link !== this.link)
      return;
    const token: string | null = this.pendingToken;
    this.pendingToken = null;
    this.sentToken = token;
    if (!Object.isNull(token))
      this.send({ [Resources.relayAuthenticateField]: { [Resources.relayVersionField]: Resources.relayVersion, [Resources.relayServerField]: Resources.host,
        [Resources.relayTokenField]: token } });
  }

  public message(link: RelayLink, text: string): void {
    if (link !== this.link)
      return;
    let reader: JsonReader;
    try {
      reader = JsonReader.parse(text);
      if (reader.hasField(Resources.relayAuthenticatedField))
        this.authenticated();
      else if (reader.hasField(Resources.relaySubscribedField))
        this.subscribed(reader.readObject(Resources.relaySubscribedField));
      else if (reader.hasField(Resources.relayKindField))
        this.noticed(reader);
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.log(Resources.formatRelayMessageUnread(String(error)));
    }
  }

  public closed(link: RelayLink, code: number): void {
    if (link !== this.link)
      return;
    const sentToken: string | null = this.sentToken;
    this.link = null;
    this.pendingToken = null;
    this.sentToken = null;
    this.isAuthenticated = false;
    this.endLookups();
    this.uncover();
    this.log(Resources.formatRelayClosed(code));
    if (code === Resources.relayCloseRefused && !Object.isNull(sentToken))
      this.token.recheck(sentToken);
    if (code === Resources.relayCloseTooMany)
      this.listener.limitReached();
    if (code === Resources.relayCloseAgain)
      this.wait(Resources.relayAgainWait * this.timers.random(), this.connecting.signal);
    else
      this.retry(this.connecting.signal);
  }

  private disconnect(): void {
    this.connecting.abort();
    this.connecting = new AbortController();
    this.stopTimer?.();
    this.stopTimer = null;
    this.attempts = 0;
    this.isConnecting = false;
    this.pendingToken = null;
    this.sentToken = null;
    this.endLookups();
    const link: RelayLink | null = this.link;
    this.link = null;
    this.isAuthenticated = false;
    link?.close();
    this.uncover();
  }

  private uncover(): void {
    if (this.covered.size === 0)
      return;
    this.covered.clear();
    this.listener.coverageChanged([]);
  }

  private async connectAsync(signal: AbortSignal): Promise<void> {
    this.isConnecting = true;
    let token: string | null;
    try {
      token = await this.token.readAsync(signal);
    }
    catch (error) {
      if (signal.aborted)
        return;
      this.isConnecting = false;
      this.log(Resources.formatRelayTokenUnread(String(error)));
      this.retry(signal);
      return;
    }
    if (signal.aborted)
      return;
    this.isConnecting = false;
    if (Object.isNull(token) || this.watches.size === 0)
      return;
    this.pendingToken = token;
    this.link = new RelayLink(this, this.sockets, this.address);
  }

  private retry(signal: AbortSignal): void {
    this.wait(this.delayAfter(this.attempts), signal);
    this.attempts++;
  }

  private delayAfter(tries: number): number {
    return Resources.relayShortestWait + Math.min(Resources.relayLongestSpread, Resources.relayFirstSpread * 2 ** tries) * this.timers.random();
  }

  private wait(delay: number, signal: AbortSignal): void {
    this.stopTimer = this.timers.start(delay, () => {
      this.stopTimer = null;
      void this.connectAsync(signal);
    });
  }

  private pathsOf(id: string): readonly string[] {
    return [...this.watches.values()].filter(t => t.id === id).map(t => t.path);
  }

  private resolveMissing(watches: Iterable<RelayWatch>): void {
    for (const watch of watches)
      if (Object.isNull(watch.id) && !watch.isAsking)
        void this.resolveAsync(watch);
  }

  private endLookups(): void {
    this.stopLookup?.();
    this.stopLookup = null;
    this.due.clear();
    for (const watch of this.watches.values())
      watch.tries = 0;
  }

  private planLookup(watch: RelayWatch): void {
    if (!this.isAuthenticated || watch.tries >= Resources.relayLookupLimit)
      return;
    const delay: number = this.delayAfter(watch.tries);
    watch.tries++;
    this.due.add(watch);
    if (!Object.isNull(this.stopLookup))
      return;
    this.stopLookup = this.timers.start(delay, () => {
      this.stopLookup = null;
      const due: readonly RelayWatch[] = [...this.due];
      this.due.clear();
      this.resolveMissing(due);
    });
  }

  private async resolveAsync(watch: RelayWatch): Promise<void> {
    const { path, signal } = watch;
    watch.isAsking = true;
    let id: string | null = null;
    try {
      id = await this.ids.idOfAsync(path, signal);
    }
    catch (error) {
      if (!signal.aborted)
        this.log(Resources.formatRelayRepositoryUnread(path, String(error)));
    }
    if (signal.aborted)
      return;
    watch.isAsking = false;
    if (Object.isNull(id)) {
      this.planLookup(watch);
      return;
    }
    const isCovered: boolean = this.pathsOf(id).some(t => this.covered.has(t));
    watch.id = id;
    if (isCovered)
      this.cover([id]);
    else if (this.isAuthenticated)
      this.subscribe([id]);
  }

  private authenticated(): void {
    this.isAuthenticated = true;
    this.attempts = 0;
    const ids: string[] = [...new Set<string>([...this.watches.values()].flatMap(t => Object.isNull(t.id) ? [] : [t.id]))];
    if (ids.length > 0)
      this.subscribe(ids);
    this.listener.connected();
    this.resolveMissing(this.watches.values());
  }

  private subscribe(ids: readonly string[]): void {
    this.send({ [Resources.relaySubscribeField]: { [Resources.relayServerField]: Resources.host, [Resources.relayRepositoriesField]: ids } });
  }

  private subscribed(reader: JsonReader): void {
    const accepted: readonly string[] = reader.readStringArray(Resources.relayRepositoriesField);
    this.refuse(reader.readStringArray(Resources.relayRefusedField));
    this.cover(accepted);
  }

  private refuse(ids: readonly string[]): void {
    const removed: readonly string[] = ids.flatMap(t => this.pathsOf(t)).filter(t => this.covered.delete(t));
    if (removed.length > 0)
      this.listener.coverageChanged([...this.covered]);
  }

  private cover(ids: readonly string[]): void {
    const added: readonly string[] = ids.flatMap(t => this.pathsOf(t)).filter(t => !this.covered.has(t));
    if (added.length === 0)
      return;
    for (const path of added)
      this.covered.add(path);
    this.listener.coverageChanged([...this.covered]);
  }

  private noticed(reader: JsonReader): void {
    const paths: readonly string[] = this.pathsOf(reader.readString(Resources.relayRepositoryField));
    const kind: HostEventKind | undefined = GitHubEventsRelay.KINDS.get(reader.readString(Resources.relayKindField));
    if (Object.isUndefined(kind) || reader.readString(Resources.relayServerField) !== Resources.host)
      return;
    for (const path of paths)
      this.listener.noticed(new HostEventKey(Resources.host, path, kind, reader.readNullableInteger(Resources.relayPullRequestField),
        reader.readNullableString(Resources.relayCommitField), reader.readNullableString(Resources.relayRunField),
        reader.readNullableInteger(Resources.relayIssueField)));
  }

  private send(message: JsonObject): void {
    this.link?.send(JSON.stringify(message));
  }
}
