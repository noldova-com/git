/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { TokenGrant } from "./token-grant.ts";

export class DevicePoll {
  public readonly grant: TokenGrant | null;
  public readonly slowDown: boolean;
  public readonly interval: number | null;

  private constructor(grant: TokenGrant | null, slowDown: boolean, interval: number | null) {
    this.grant = grant;
    this.slowDown = slowDown;
    this.interval = interval;
  }

  public static pending(): DevicePoll {
    return new DevicePoll(null, false, null);
  }

  public static slowedDown(interval: number | null): DevicePoll {
    return new DevicePoll(null, true, interval);
  }

  public static granted(grant: TokenGrant): DevicePoll {
    return new DevicePoll(grant, false, null);
  }
}
