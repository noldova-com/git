/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RowFocusStep {
  public readonly isFocused: boolean;
  public readonly isMarked: boolean;

  public constructor(isFocused: boolean, isMarked: boolean) {
    this.isFocused = isFocused;
    this.isMarked = isMarked;
  }
}
