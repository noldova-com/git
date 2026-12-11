/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IRelayTimers } from "../interfaces/i-relay-timers.ts";

export class RelayTimers implements IRelayTimers {
  public start(delay: number, run: () => void): () => void {
    const timer: NodeJS.Timeout = setTimeout(run, delay);
    return () => clearTimeout(timer);
  }

  public random(): number {
    return Math.random();
  }
}
