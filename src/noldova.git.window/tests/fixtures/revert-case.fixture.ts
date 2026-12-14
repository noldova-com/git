/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RevertCase {
  public readonly original: string;
  public readonly modified: string;
  public readonly change: number;
  public readonly reverted: string;
  // Whether the diff also shows lines whose sides differ only in whitespace at their start or end.
  public readonly showsWhitespace: boolean;

  public constructor(original: string, modified: string, change: number, reverted: string, showsWhitespace: boolean = false) {
    this.original = original;
    this.modified = modified;
    this.change = change;
    this.reverted = reverted;
    this.showsWhitespace = showsWhitespace;
  }
}
