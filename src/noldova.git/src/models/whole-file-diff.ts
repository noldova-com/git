/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DiffLine } from "@noldova/git.protocol";

export class WholeFileDiff {
  // Git's own rows, one character to a byte, each with its mark and line end; the lines are the same rows as a person sees them.
  public readonly rows: readonly string[];
  public readonly lines: readonly DiffLine[];

  public constructor(rows: readonly string[], lines: readonly DiffLine[]) {
    this.rows = rows;
    this.lines = lines;
  }
}
