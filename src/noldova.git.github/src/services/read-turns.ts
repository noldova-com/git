/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

export class ReadTurns {
  private readonly limit: number;
  private readonly urgent: (() => void)[] = [];
  private readonly waiting: (() => void)[] = [];
  private running: number = 0;

  public constructor(limit: number) {
    this.limit = limit;
  }

  public async takeAsync<T>(isUrgent: boolean, signal: AbortSignal, readAsync: () => Promise<T>): Promise<T> {
    if (this.running < this.limit)
      this.running++;
    else
      await new Promise<void>(resolve => (isUrgent ? this.urgent : this.waiting).push(resolve));
    try {
      signal.throwIfAborted();
      return await readAsync();
    }
    finally {
      const next: (() => void) | undefined = this.urgent.shift() ?? this.waiting.shift();
      if (Object.isUndefined(next))
        this.running--;
      else
        next();
    }
  }
}
