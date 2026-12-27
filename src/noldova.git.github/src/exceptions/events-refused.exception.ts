/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { EventsRefusal } from "../enums/events-refusal.ts";
import { Resources } from "../resources.ts";
import { GitHubException } from "./github.exception.ts";

export class EventsRefusedException extends GitHubException {
  public readonly refusal: EventsRefusal;
  public readonly retryAfter: number | null;
  public readonly reason: string | null;

  public constructor(refusal: EventsRefusal, retryAfter: number | null = null, reason: string | null = null) {
    super(Resources.formatEventsRefused(refusal));

    this.refusal = refusal;
    this.retryAfter = retryAfter;
    this.reason = reason;
  }
}
