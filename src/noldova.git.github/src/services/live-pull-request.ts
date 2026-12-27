/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

import "@noldova/context.core";
import { JsonException, JsonReader } from "@noldova/context.json";

import { EventsRefusal } from "../enums/events-refusal.ts";
import { EventsRefusedException } from "../exceptions/events-refused.exception.ts";
import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import type { EventSubscription } from "../models/event-subscription.ts";
import type { FollowedPullRequest } from "../models/followed-pull-request.ts";
import { Resources } from "../resources.ts";
import type { AccountSubscriptions } from "./account-subscriptions.ts";
import { EventStreamReader } from "./event-stream-reader.ts";
import type { GitHubEvents } from "./github-events.ts";
import { ReconnectWait } from "./reconnect-wait.ts";

export class LivePullRequest {
  private readonly events: GitHubEvents;
  private readonly tokens: IGitHubTokens;
  private readonly subscriptionsOf: (token: string) => AccountSubscriptions;
  private readonly changed: (pullRequest: FollowedPullRequest, delay: number) => void;
  private readonly liveChanged: () => void;
  private readonly placeChanged: () => void;
  private readonly isOpened: () => boolean;
  private readonly isClosedAsync: (signal: AbortSignal) => Promise<boolean | null>;
  private readonly stopped: AbortController = new AbortController();
  private token: string | null = null;
  private subscriptions: AccountSubscriptions | null = null;
  private live: boolean = false;
  private ended: boolean = false;
  private waiting: boolean = false;
  private placed: boolean = true;
  private full: boolean = false;
  private isLost: boolean = false;
  private lapse: ReturnType<typeof setTimeout> | undefined = undefined;

  public readonly pullRequest: FollowedPullRequest;
  public releasedAt: number | null = null;

  public constructor(pullRequest: FollowedPullRequest, events: GitHubEvents, tokens: IGitHubTokens, subscriptionsOf: (token: string) => AccountSubscriptions,
    changed: (pullRequest: FollowedPullRequest, delay: number) => void, liveChanged: () => void, placeChanged: () => void,
    isOpened: () => boolean, isClosedAsync: (signal: AbortSignal) => Promise<boolean | null>) {
    this.pullRequest = pullRequest;
    this.events = events;
    this.tokens = tokens;
    this.subscriptionsOf = subscriptionsOf;
    this.changed = changed;
    this.liveChanged = liveChanged;
    this.placeChanged = placeChanged;
    this.isOpened = isOpened;
    this.isClosedAsync = isClosedAsync;
  }

  public get isLive(): boolean {
    return this.live;
  }

  public get isSignedOut(): boolean {
    return this.ended || !Object.isNull(this.token) && !this.tokens.holds(this.token);
  }

  public get isAway(): boolean {
    return this.ended || this.waiting;
  }

  public get hasPlace(): boolean {
    return this.placed;
  }

  public get isFull(): boolean {
    return this.waiting && this.full;
  }

  public get hasExtra(): boolean {
    return this.subscriptions?.holdsExtra(this.pullRequest.address) ?? false;
  }

  public takePlace(): void {
    this.placed = true;
  }

  public async runAsync(): Promise<void> {
    const signal: AbortSignal = this.stopped.signal;
    let failures: number = 0;
    try {
      for (;;) {
        const token: string | null = await this.tokens.tokenForAsync(Resources.host, this.pullRequest.repository.repositoryPath, signal);
        this.token = token;
        if (Object.isNull(token))
          break;
        let retryAfter: number = 0;
        this.isLost = false;
        try {
          failures = await this.listenAsync(token, signal) ? 0 : failures + 1;
        }
        catch (error) {
          if (!(error instanceof EventsRefusedException))
            throw error;
          if (error.refusal === EventsRefusal.SignedOut) {
            await this.tokens.refusedAsync(token);
            break;
          }
          if (!this.isLost)
            this.subscriptionsOf(token).state.refuse(this.pullRequest.address, error);
          failures++;
          retryAfter = error.retryAfter ?? 0;
          this.full = error.refusal === EventsRefusal.Full;
        }
        if (this.isLost && await this.isSurelyClosedAsync(signal)) {
          this.changed(this.pullRequest, Resources.eventTellDelay);
          this.leavePlace();
          await this.reopenedAsync(signal);
        }
        if (retryAfter > 0)
          this.leavePlace();
        await timers.setTimeout(retryAfter + ReconnectWait.after(failures), undefined, { signal });
        if (this.waiting) {
          this.waiting = false;
          this.placeChanged();
          signal.throwIfAborted();
        }
      }
      signal.throwIfAborted();
      this.ended = true;
      this.placed = false;
      this.placeChanged();
    }
    catch (error) {
      if (!signal.aborted)
        throw error;
    }
  }

  public async hasOtherTokenAsync(): Promise<boolean> {
    try {
      return await this.tokens.tokenForAsync(Resources.host, this.pullRequest.repository.repositoryPath, this.stopped.signal) !== this.token;
    }
    catch (error) {
      if (!this.stopped.signal.aborted)
        throw error;
      return false;
    }
  }

  public stop(): void {
    this.stopped.abort();
    this.subscriptions?.giveBack(this.pullRequest.address);
    this.subscriptions?.state.leave(this.pullRequest.address);
    clearTimeout(this.lapse);
    this.live = false;
  }

  private async reopenedAsync(signal: AbortSignal): Promise<void> {
    do
      await timers.setTimeout(Resources.closedPlacesInterval, undefined, { signal });
    while (await this.isClosedAsync(signal) !== false);
  }

  private async isSurelyClosedAsync(signal: AbortSignal): Promise<boolean> {
    let isClosed: boolean | null = await this.isClosedAsync(signal);
    for (let failures: number = 1; Object.isNull(isClosed); failures++) {
      await timers.setTimeout(ReconnectWait.after(failures), undefined, { signal });
      isClosed = await this.isClosedAsync(signal);
    }
    return isClosed;
  }

  private leavePlace(): void {
    this.waiting = true;
    this.placed = false;
    this.placeChanged();
  }

  private async listenAsync(token: string, signal: AbortSignal): Promise<boolean> {
    const subscriptions: AccountSubscriptions = this.subscriptionsOf(token);
    this.subscriptions = subscriptions;
    const subscription: EventSubscription = await subscriptions.takeAsync(this.pullRequest.address, signal, this.isOpened);
    const silent: AbortController = new AbortController();
    const watch: ReturnType<typeof setTimeout> = setTimeout(() => silent.abort(new DOMException(Resources.streamSilentMessage, Resources.timeoutErrorName)),
      Resources.streamSilence);
    const either: AbortSignal = AbortSignal.any([signal, silent.signal]);
    let openedAt: number = Infinity;
    try {
      const stream: ReadableStream<Uint8Array> = await this.openAsync(token, subscriptions, subscription, either);
      openedAt = Date.now();
      subscriptions.state.opened(this.pullRequest.address);
      this.connected();
      for await (const event of EventStreamReader.readAsync(stream, either, () => void watch.refresh())) {
        if (event.name === Resources.streamEndEvent) {
          if (LivePullRequest.outcomeOf(event.data) !== Resources.reconnectOutcome)
            this.lose(subscriptions, subscription);
          break;
        }
        if (Resources.pullRequestEventTypes.includes(event.name))
          this.changed(this.pullRequest, Resources.eventTellDelay);
      }
    }
    finally {
      clearTimeout(watch);
      this.disconnected();
    }
    signal.throwIfAborted();
    return Date.now() - openedAt >= Resources.steadyStream;
  }

  private async openAsync(token: string, subscriptions: AccountSubscriptions, subscription: EventSubscription,
    signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    try {
      return await this.events.openAsync(token, subscription.id, signal);
    }
    catch (error) {
      if (!(error instanceof EventsRefusedException) || error.refusal !== EventsRefusal.Missing)
        throw error;
      this.lose(subscriptions, subscription);
      throw new EventsRefusedException(EventsRefusal.Unavailable);
    }
  }

  private lose(subscriptions: AccountSubscriptions, subscription: EventSubscription): void {
    subscriptions.forget(subscription);
    this.isLost = true;
  }

  private connected(): void {
    clearTimeout(this.lapse);
    this.lapse = undefined;
    if (!this.live) {
      this.live = true;
      this.liveChanged();
    }
    this.changed(this.pullRequest, Resources.connectionTellDelay);
  }

  private disconnected(): void {
    if (!this.live || this.stopped.signal.aborted)
      return;
    this.lapse ??= setTimeout(() => {
      this.lapse = undefined;
      this.live = false;
      this.liveChanged();
    }, Resources.liveGrace);
  }

  private static outcomeOf(data: string): string | null {
    try {
      const reader: JsonReader = JsonReader.parse(data);
      return reader.hasField(Resources.dataField) ? reader.readObject(Resources.dataField).readString(Resources.outcomeField)
        : reader.readString(Resources.outcomeField);
    }
    catch (error) {
      if (!(error instanceof SyntaxError || error instanceof JsonException))
        throw error;
      return null;
    }
  }
}
