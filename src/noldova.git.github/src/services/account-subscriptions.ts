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
import { Resources } from "../resources.ts";
import type { GitHubEvents } from "./github-events.ts";

export class AccountSubscriptions {
  private readonly events: GitHubEvents;
  private readonly token: string;
  private readonly known: Map<string, EventSubscription> = new Map();
  private readAt: number | null = null;
  private createdAt: number = 0;
  private refused: EventsRefusal = EventsRefusal.Unavailable;
  private refusedUntil: number = 0;
  private queue: Promise<void> = Promise.resolve();

  public constructor(events: GitHubEvents, token: string) {
    this.events = events;
    this.token = token;
  }

  public takeAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    const taken: Promise<EventSubscription> = this.queue.then(() => this.findAsync(address, signal));
    this.queue = taken.then(() => undefined, () => undefined);
    return taken;
  }

  public forget(subscription: EventSubscription): void {
    this.known.delete(subscription.id);
  }

  private async findAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    signal.throwIfAborted();
    const now: number = Date.now();
    if (now < this.refusedUntil)
      throw new EventsRefusedException(this.refused, this.refusedUntil - now);
    try {
      return this.activeFor(address) ?? await this.makeAsync(address, signal);
    }
    catch (error) {
      if (error instanceof EventsRefusedException && error.refusal !== EventsRefusal.Missing && !Object.isNull(error.retryAfter)) {
        this.refused = error.refusal;
        this.refusedUntil = Date.now() + error.retryAfter;
      }
      throw error;
    }
  }

  private async makeAsync(address: string, signal: AbortSignal): Promise<EventSubscription> {
    if (Object.isNull(this.readAt) || Date.now() - this.readAt >= Resources.subscriptionListFreshFor) {
      const listed: readonly EventSubscription[] = await this.events.listAsync(this.token, signal);
      this.readAt = Date.now();
      this.known.clear();
      for (const subscription of listed)
        this.known.set(subscription.id, subscription);
      const found: EventSubscription | null = this.activeFor(address);
      if (!Object.isNull(found))
        return found;
    }
    if ([...this.known.values()].filter(t => t.isActiveAt(Date.now())).length >= Resources.maximumActiveSubscriptions)
      throw new EventsRefusedException(EventsRefusal.Full, Resources.eventsFullWait);
    const wait: number = this.createdAt + Resources.subscriptionPace - Date.now();
    if (wait > 0)
      await timers.setTimeout(wait, undefined, { signal });
    this.createdAt = Date.now();
    const created: EventSubscription = await this.events.createAsync(this.token, address, signal);
    this.known.set(created.id, created);
    return created;
  }

  private activeFor(address: string): EventSubscription | null {
    const now: number = Date.now();
    return [...this.known.values()].find(t => t.isActiveAt(now) && t.covers(address)) ?? null;
  }
}
