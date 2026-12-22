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
import type { EventSubscription } from "../models/event-subscription.ts";
import type { EventSubscriptionList } from "../models/event-subscription-list.ts";
import { Resources } from "../resources.ts";
import type { GitHubEvents } from "./github-events.ts";
import { ReconnectWait } from "./reconnect-wait.ts";

export class AccountSubscriptions {
  private readonly events: GitHubEvents;
  private readonly token: string;
  private readonly known: Map<string, EventSubscription> = new Map();
  private unreadable: number = 0;
  private readAt: number | null = null;
  private createdAt: number = 0;
  private refused: EventsRefusal = EventsRefusal.Unavailable;
  private refusedUntil: number = 0;
  private failures: number = 0;
  private queue: Promise<void> = Promise.resolve();

  public constructor(events: GitHubEvents, token: string) {
    this.events = events;
    this.token = token;
  }

  public async takeAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    signal.throwIfAborted();
    const known: EventSubscription | null = this.activeFor(address);
    if (!Object.isNull(known))
      return known;
    const taken: Promise<EventSubscription> = this.queue.then(() => this.findAsync(address, signal));
    this.queue = taken.then(() => undefined, () => undefined);
    return taken;
  }

  public forget(subscription: EventSubscription): void {
    this.known.delete(subscription.id);
  }

  private async findAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    signal.throwIfAborted();
    const known: EventSubscription | null = this.activeFor(address);
    if (!Object.isNull(known))
      return known;
    const now: number = Date.now();
    if (now < this.refusedUntil)
      throw new EventsRefusedException(this.refused, this.refusedUntil - now);
    try {
      const made: EventSubscription = await this.makeAsync(address, signal);
      this.failures = 0;
      return made;
    }
    catch (error) {
      if (!(error instanceof EventsRefusedException) || error.refusal === EventsRefusal.Missing)
        throw error;
      this.failures++;
      const wait: number = Math.max(error.retryAfter ?? 0, ReconnectWait.after(this.failures));
      this.refused = error.refusal;
      this.refusedUntil = Date.now() + wait;
      throw new EventsRefusedException(error.refusal, wait);
    }
  }

  private async makeAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    if (Object.isNull(this.readAt) || Date.now() - this.readAt >= Resources.subscriptionListFreshFor) {
      const listed: EventSubscriptionList = await this.listAsync(signal);
      this.readAt = Date.now();
      this.unreadable = listed.unreadable;
      this.known.clear();
      for (const subscription of listed.subscriptions)
        this.known.set(subscription.id, subscription);
      const found: EventSubscription | null = this.activeFor(address);
      if (!Object.isNull(found))
        return found;
    }
    if (this.unreadable + [...this.known.values()].filter(t => t.isActiveAt(Date.now())).length >= Resources.maximumActiveSubscriptions)
      throw new EventsRefusedException(EventsRefusal.Full, Resources.eventsFullWait);
    const wait: number = this.createdAt + Resources.subscriptionPace - Date.now();
    if (wait > 0)
      await timers.setTimeout(wait, undefined, { signal });
    this.createdAt = Date.now();
    const created: EventSubscription = await this.events.createAsync(this.token, address, signal);
    this.known.set(created.id, created);
    return created;
  }

  private async listAsync(signal: AbortSignal): Promise<EventSubscriptionList> {
    try {
      return await this.events.listAsync(this.token, signal);
    }
    catch (error) {
      if (error instanceof EventsRefusedException && error.refusal === EventsRefusal.Missing)
        throw new EventsRefusedException(EventsRefusal.NotEnabled, error.retryAfter);
      throw error;
    }
  }

  private activeFor(address: string): EventSubscription | null {
    const now: number = Date.now();
    return [...this.known.values()].find(t => t.isActiveAt(now) && t.covers(address)) ?? null;
  }
}
