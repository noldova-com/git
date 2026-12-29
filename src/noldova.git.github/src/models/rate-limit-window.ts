/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

export class RateLimitWindow {
  public readonly remaining: number;
  public readonly resetAt: number;

  public constructor(remaining: number, resetAt: number) {
    this.remaining = remaining;
    this.resetAt = resetAt;
  }

  public replaces(known: RateLimitWindow | undefined): boolean {
    return Object.isUndefined(known) || this.resetAt > known.resetAt || this.resetAt === known.resetAt && this.remaining < known.remaining;
  }

  public isNearAt(now: number, floor: number): boolean {
    return this.remaining < floor && now < this.resetAt;
  }
}
