/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What the index holds for a file: its text, null when that isn't text, and whether it has no entry at all, or others than the file's one.
export class IndexSide {
  public readonly text: string | null;
  public readonly isMissing: boolean;
  public readonly hasOthers: boolean;

  public constructor(text: string | null, isMissing: boolean, hasOthers: boolean) {
    this.text = text;
    this.isMissing = isMissing;
    this.hasOthers = hasOthers;
  }
}
