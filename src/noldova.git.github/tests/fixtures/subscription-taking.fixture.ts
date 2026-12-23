/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { vi } from "vitest";

import { EventsRefusedException } from "../../src/exceptions/events-refused.exception.ts";
import type { AccountSubscriptions } from "../../src/services/account-subscriptions.ts";

export class SubscriptionTaking {
  public static readonly signal: AbortSignal = new AbortController().signal;

  public static addressOf(number: number): string {
    return `https://github.com/octocat/hello-world/pull/${number}`;
  }

  public static openedAsync(subscriptions: AccountSubscriptions, number: number): Promise<unknown> {
    return SubscriptionTaking.outcomeAsync(subscriptions, number, SubscriptionTaking.signal, true);
  }

  public static async outcomeAsync(subscriptions: AccountSubscriptions, number: number, signal: AbortSignal = SubscriptionTaking.signal,
    isOpened: boolean = false): Promise<unknown> {
    let outcome: unknown = "waiting";
    void subscriptions.takeAsync(SubscriptionTaking.addressOf(number), signal, () => isOpened).then(t => {
      outcome = t.id;
    }, (error: unknown) => {
      outcome = error instanceof EventsRefusedException ? [error.refusal, error.retryAfter] : error;
    });
    await vi.advanceTimersByTimeAsync(0);
    return outcome;
  }
}
