/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class ButtonPlace {
  public readonly endInset: number;
  public readonly centreOffset: number;

  public constructor(endInset: number, centreOffset: number) {
    this.endInset = endInset;
    this.centreOffset = centreOffset;
  }
}
