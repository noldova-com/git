/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LogLine {
  public readonly number: number | null;
  public readonly text: string;
  public readonly isError: boolean;

  public constructor(number: number | null, text: string, isError: boolean) {
    this.number = number;
    this.text = text;
    this.isError = isError;
  }
}
