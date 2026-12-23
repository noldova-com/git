/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { EventSubscription } from "./event-subscription.ts";

export class CreatedSubscription {
  public readonly subscription: EventSubscription;
  public readonly isNew: boolean;

  public constructor(subscription: EventSubscription, isNew: boolean) {
    this.subscription = subscription;
    this.isNew = isNew;
  }
}
