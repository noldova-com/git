/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DocumentDiff, LineChange } from "@noldova/code.editor.diff";

// A change and the two texts its lines count in, taken together at the click, as a later edit or read may move the lines.
export class GitShownChange {
  public readonly lines: LineChange;
  public readonly original: string;
  public readonly modified: string;

  public constructor(lines: LineChange, original: string, modified: string) {
    this.lines = lines;
    this.original = original;
    this.modified = modified;
  }

  public static of(diff: DocumentDiff, lines: LineChange): GitShownChange {
    return new GitShownChange(lines, diff.original.text(), diff.modified.text());
  }
}
