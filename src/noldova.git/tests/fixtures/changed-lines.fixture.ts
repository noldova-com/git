/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// One change's lines on each side, counted from 0 and ending before the end line, as the window sends them.
export class ChangedLines {
  public readonly originalStart: number;
  public readonly originalEnd: number;
  public readonly modifiedStart: number;
  public readonly modifiedEnd: number;

  public constructor(originalStart: number, originalEnd: number, modifiedStart: number, modifiedEnd: number) {
    this.originalStart = originalStart;
    this.originalEnd = originalEnd;
    this.modifiedStart = modifiedStart;
    this.modifiedEnd = modifiedEnd;
  }
}
