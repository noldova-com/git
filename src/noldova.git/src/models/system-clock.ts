/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IClock } from "../interfaces/i-clock.ts";

// The process's own clock: the wall time, and a timer that never keeps the process alive.
export class SystemClock implements IClock {
  public now(): number {
    return Date.now();
  }

  public after(milliseconds: number, run: () => void): () => void {
    const timer: NodeJS.Timeout = setTimeout(run, milliseconds);
    timer.unref();

    return () => clearTimeout(timer);
  }
}
