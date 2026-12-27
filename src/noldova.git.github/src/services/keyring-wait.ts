/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

export class KeyringWait {
  public static async untilAsync(restored: Promise<void>, patience: number, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const answered: AbortController = new AbortController();
    try {
      await Promise.race([restored,
        timers.setTimeout(patience, undefined, { signal: AbortSignal.any([signal, answered.signal]) }).catch(() => undefined)]);
    }
    finally {
      answered.abort();
    }
    signal.throwIfAborted();
  }
}
