/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { JsonException, type JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { EventSubscription } from "./event-subscription.ts";

export class EventSubscriptionList {
  public readonly subscriptions: readonly EventSubscription[];
  public readonly unreadable: number;

  public constructor(subscriptions: readonly EventSubscription[], unreadable: number) {
    this.subscriptions = subscriptions;
    this.unreadable = unreadable;
  }

  public static fromJson(reader: JsonReader): EventSubscriptionList {
    const subscriptions: EventSubscription[] = [];
    let unreadable: number = 0;
    for (const listed of reader.readObjectArray(Resources.subscriptionsField)) {
      try {
        subscriptions.push(EventSubscription.fromJson(listed));
      }
      catch (error) {
        if (!(error instanceof JsonException))
          throw error;
        unreadable++;
      }
    }
    return new EventSubscriptionList(subscriptions, unreadable);
  }
}
