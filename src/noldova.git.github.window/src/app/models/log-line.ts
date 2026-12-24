/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LogLine {
  public readonly index: number;
  public readonly number: number | null;
  public readonly text: string;
  public readonly isError: boolean;

  public constructor(index: number, text: string, isError: boolean, isNumbered: boolean) {
    this.index = index;
    this.number = isNumbered ? index + 1 : null;
    this.text = text;
    this.isError = isError;
  }
}
