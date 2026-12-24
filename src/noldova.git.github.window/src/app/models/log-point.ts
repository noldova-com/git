/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LogPoint {
  public readonly line: number;
  public readonly offset: number;

  public constructor(line: number, offset: number) {
    this.line = line;
    this.offset = offset;
  }

  public isAfter(other: LogPoint): boolean {
    return this.line > other.line || (this.line === other.line && this.offset > other.offset);
  }
}
