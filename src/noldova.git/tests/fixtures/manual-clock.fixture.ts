/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { IClock } from "../../src/interfaces/i-clock.ts";

interface IManualTimer {
  readonly at: number;
  readonly run: () => void;
}

// A clock a test moves by hand: its time stands still until advanced, and a callback runs once the time reaches its delay.
export class ManualClock implements IClock {
  private readonly timers: Set<IManualTimer> = new Set<IManualTimer>();
  private time: number = 0;

  public get pending(): number {
    return this.timers.size;
  }

  public now(): number {
    return this.time;
  }

  public after(milliseconds: number, run: () => void): () => void {
    const timer: IManualTimer = { at: this.time + milliseconds, run };
    this.timers.add(timer);

    return () => this.timers.delete(timer);
  }

  public advance(milliseconds: number): void {
    this.time += milliseconds;
    for (const timer of [...this.timers].filter(t => t.at <= this.time)) {
      this.timers.delete(timer);
      timer.run();
    }
  }
}
