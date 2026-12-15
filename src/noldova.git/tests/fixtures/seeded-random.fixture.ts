/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The same numbers on every run and system, so a case that fails can be run again.
export class SeededRandom {
  private state: number;

  public constructor(seed: number) {
    this.state = seed;
  }

  public below(count: number): number {
    this.state = (Math.imul(this.state, 1_103_515_245) + 12_345) >>> 0;
    return (this.state >>> 16) % count;
  }
}
