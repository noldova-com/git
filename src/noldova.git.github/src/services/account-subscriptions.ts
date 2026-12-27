/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

import "@noldova/context.core";

import { EventsRefusal } from "../enums/events-refusal.ts";
import { EventsRefusedException } from "../exceptions/events-refused.exception.ts";
import type { CreatedSubscription } from "../models/created-subscription.ts";
import type { EventSubscription } from "../models/event-subscription.ts";
import type { EventSubscriptionList } from "../models/event-subscription-list.ts";
import { Resources } from "../resources.ts";
import type { GitHubEvents } from "./github-events.ts";
import type { LiveState } from "./live-state.ts";
import { ReconnectWait } from "./reconnect-wait.ts";
import { StepQueue } from "./step-queue.ts";

export class AccountSubscriptions {
  private static readonly unending: AbortSignal = new AbortController().signal;
  private readonly events: GitHubEvents;
  private readonly token: string;
  private readonly failed: (error: unknown) => void;
  private readonly state: LiveState;
  private readonly known: Map<string, EventSubscription> = new Map();
  private readonly made: Set<string> = new Set();
  private readonly extras: Set<string> = new Set();
  private readonly leaving: Map<string, EventSubscription> = new Map();
  private readonly underWay: Set<Promise<unknown>> = new Set();
  private readonly closed: AbortController = new AbortController();
  private unreadable: number = 0;
  private readAt: number | null = null;
  private createdAt: number = 0;
  private refused: EventsRefusal = EventsRefusal.Unavailable;
  private refusedUntil: number = 0;
  private openedRefusedUntil: number = 0;
  private failures: number = 0;
  private readonly queue: StepQueue = new StepQueue();

  public constructor(events: GitHubEvents, token: string, failed: (error: unknown) => void, state: LiveState) {
    this.events = events;
    this.token = token;
    this.failed = failed;
    this.state = state;
  }

  public async takeAsync(address: string, signal: AbortSignal, isOpened: () => boolean): Promise<EventSubscription> {
    signal.throwIfAborted();
    const known: EventSubscription | null = this.activeFor(address);
    if (!Object.isNull(known))
      return known;
    return this.queue.addAsync(isOpened, () => this.findAsync(address, signal, isOpened));
  }

  public holdsExtra(address: string): boolean {
    return !Object.isNull(this.extraFor(address));
  }

  public giveBack(address: string): void {
    const extra: EventSubscription | null = this.extraFor(address);
    if (!Object.isNull(extra))
      this.release(extra);
  }

  public holdsMade(address: string): boolean {
    return !Object.isNull(this.madeFor(address));
  }

  public giveBackMade(address: string): void {
    const made: EventSubscription | null = this.madeFor(address);
    if (!Object.isNull(made))
      this.release(made);
  }

  public async settledAsync(): Promise<void> {
    while (this.underWay.size > 0)
      await Promise.allSettled([...this.underWay]);
  }

  public close(): void {
    this.closed.abort();
  }

  public forget(subscription: EventSubscription): void {
    this.known.delete(subscription.id);
    this.made.delete(subscription.id);
    this.extras.delete(subscription.id);
  }

  private async findAsync(address: string, signal: AbortSignal, isOpened: () => boolean): Promise<EventSubscription> {
    signal.throwIfAborted();
    const known: EventSubscription | null = this.activeFor(address);
    if (!Object.isNull(known))
      return known;
    const now: number = Date.now();
    const refusedUntil: number = isOpened() ? this.openedRefusedUntil : this.refusedUntil;
    if (now < refusedUntil)
      throw new EventsRefusedException(this.refused, refusedUntil - now);
    let made: EventSubscription | null;
    try {
      made = await this.finishAsync(this.makeAsync(address, signal, isOpened));
    }
    catch (error) {
      if (!(error instanceof EventsRefusedException) || error.refusal === EventsRefusal.Missing)
        throw error;
      throw this.refuse(error.refusal, error.retryAfter, true, error.reason);
    }
    if (Object.isNull(made))
      throw this.refuse(EventsRefusal.Full, Resources.eventsFullWait, isOpened(), null);
    this.failures = 0;
    if (!this.state.isSaid || this.hasPlace(false))
      this.state.say(Resources.liveOnLine);
    return made;
  }

  private refuse(refusal: EventsRefusal, retryAfter: number | null, isForOpened: boolean, reason: string | null): EventsRefusedException {
    this.sayRefused(refusal, reason);
    this.failures++;
    const wait: number = Math.max(retryAfter ?? 0, ReconnectWait.after(this.failures));
    this.refused = refusal;
    this.refusedUntil = Date.now() + wait;
    if (isForOpened)
      this.openedRefusedUntil = this.refusedUntil;
    return new EventsRefusedException(refusal, wait);
  }

  private sayRefused(refusal: EventsRefusal, reason: string | null): void {
    if (refusal === EventsRefusal.Full)
      this.state.say(Resources.liveFullLine);
    else if (refusal !== EventsRefusal.SignedOut)
      this.state.say(Object.isNull(reason) ? Resources.liveUnansweredLine : Resources.formatLiveRefused(reason));
  }

  private async makeAsync(address: string, signal: AbortSignal, isOpened: () => boolean): Promise<EventSubscription | null> {
    if (Object.isNull(this.readAt) || Date.now() - this.readAt >= Resources.subscriptionListFreshFor) {
      const listed: EventSubscriptionList = await this.listAsync(signal);
      this.readAt = Date.now();
      this.unreadable = listed.unreadable;
      this.known.clear();
      for (const subscription of listed.subscriptions) {
        if (!this.leaving.has(subscription.id))
          this.known.set(subscription.id, subscription);
      }
      const found: EventSubscription | null = this.activeFor(address);
      if (!Object.isNull(found))
        return found;
    }
    if (!this.hasPlace(isOpened()))
      return null;
    const wait: number = this.createdAt + Resources.subscriptionPace - Date.now();
    if (wait > 0)
      await timers.setTimeout(wait, undefined, { signal });
    if (!this.hasPlace(isOpened()))
      return null;
    this.createdAt = Date.now();
    const isExtra: boolean = !this.hasPlace(false);
    const created: CreatedSubscription = await this.events.createAsync(this.token, address, isExtra ? AccountSubscriptions.unending : signal);
    const { subscription } = created;
    this.known.set(subscription.id, subscription);
    if (this.leaving.delete(subscription.id) || created.isNew) {
      this.made.add(subscription.id);
      if (isExtra)
        this.extras.add(subscription.id);
    }
    if (this.extras.has(subscription.id) && (signal.aborted || !isOpened())) {
      this.release(subscription);
      signal.throwIfAborted();
      return null;
    }
    signal.throwIfAborted();
    return subscription;
  }

  private hasPlace(isOpened: boolean): boolean {
    const now: number = Date.now();
    const active: number = this.unreadable + [...this.known.values(), ...this.leaving.values()].filter(t => t.isActiveAt(now)).length;
    return active < (isOpened ? Resources.maximumSubscriptionsWithOpened : Resources.maximumActiveSubscriptions);
  }

  private release(subscription: EventSubscription): void {
    this.known.delete(subscription.id);
    this.made.delete(subscription.id);
    this.extras.delete(subscription.id);
    this.leaving.set(subscription.id, subscription);
    this.deleteAsync(subscription).catch(this.failed);
  }

  private async deleteAsync(subscription: EventSubscription): Promise<void> {
    let failures: number = 0;
    for (let retryAfter = await this.tryDeleteAsync(subscription); !Object.isNull(retryAfter); retryAfter = await this.tryDeleteAsync(subscription))
      await timers.setTimeout(Math.max(retryAfter, ReconnectWait.after(++failures)), undefined, { ref: false });
  }

  private tryDeleteAsync(subscription: EventSubscription): Promise<number | null> {
    return this.finishAsync(this.queue.addAsync(() => true, () => this.deleteOnceAsync(subscription)));
  }

  private async finishAsync<T>(work: Promise<T>): Promise<T> {
    this.underWay.add(work);
    try {
      return await work;
    }
    finally {
      this.underWay.delete(work);
    }
  }

  private async deleteOnceAsync(subscription: EventSubscription): Promise<number | null> {
    if (this.closed.signal.aborted || !this.leaving.has(subscription.id) || !subscription.isActiveAt(Date.now()))
      return null;
    try {
      await this.events.deleteAsync(this.token, subscription.id);
    }
    catch (error) {
      if (!(error instanceof EventsRefusedException))
        throw error;
      if (error.refusal !== EventsRefusal.Missing)
        return error.refusal === EventsRefusal.SignedOut ? null : error.retryAfter ?? 0;
    }
    this.leaving.delete(subscription.id);
    return null;
  }

  private async listAsync(signal: AbortSignal): Promise<EventSubscriptionList> {
    try {
      return await this.events.listAsync(this.token, signal);
    }
    catch (error) {
      if (error instanceof EventsRefusedException && error.refusal === EventsRefusal.Missing)
        throw new EventsRefusedException(EventsRefusal.NotEnabled, error.retryAfter, error.reason);
      throw error;
    }
  }

  private extraFor(address: string): EventSubscription | null {
    return [...this.known.values()].find(t => this.extras.has(t.id) && t.covers(address)) ?? null;
  }

  private madeFor(address: string): EventSubscription | null {
    const known: EventSubscription | null = this.activeFor(address);
    return !Object.isNull(known) && this.made.has(known.id) ? known : null;
  }

  private activeFor(address: string): EventSubscription | null {
    const now: number = Date.now();
    return [...this.known.values()].find(t => t.isActiveAt(now) && t.covers(address)) ?? null;
  }
}
