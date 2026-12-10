/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A callback a ManualClock runs once its time reaches the timer's.
export class ManualTimer {
  public readonly at: number;
  public readonly run: () => void;

  public constructor(at: number, run: () => void) {
    this.at = at;
    this.run = run;
  }
}
