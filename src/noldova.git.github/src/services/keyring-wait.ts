/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

export class KeyringWait {
  public static async untilAsync(restored: Promise<void>, patience: number, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    const answered: AbortController = new AbortController();
    try {
      const isAnswered: boolean = await Promise.race([restored.then(() => true),
        timers.setTimeout(patience, false, { signal: AbortSignal.any([signal, answered.signal]) }).catch(() => false)]);
      signal.throwIfAborted();
      return isAnswered;
    }
    finally {
      answered.abort();
    }
  }
}
