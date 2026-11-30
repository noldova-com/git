/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class HunkGaps {
  public readonly gap: number;
  public readonly inset: number;
  public readonly end: number;

  public constructor(gap: number, inset: number, end: number) {
    this.gap = gap;
    this.inset = inset;
    this.end = end;
  }
}
