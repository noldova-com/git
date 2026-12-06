/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { LineChange } from "@noldova/code.editor.diff";
import { type DiffFile, type DiffLine, LineKind } from "@noldova/git.protocol";

export class GitChangeLines {
  public static of(file: DiffFile, change: LineChange): readonly number[] {
    return file.hunks.flatMap(t => t.lines).flatMap((t, index) => GitChangeLines.holds(t, change) ? [index] : []);
  }

  private static holds(line: DiffLine, change: LineChange): boolean {
    switch (line.kind) {
      case LineKind.Removed:
        return GitChangeLines.within(Number(line.oldNumber), change.originalStart, change.originalEnd);
      case LineKind.Added:
        return GitChangeLines.within(Number(line.newNumber), change.modifiedStart, change.modifiedEnd);
      default:
        return false;
    }
  }

  private static within(number: number, start: number, end: number): boolean {
    return number > start && number <= end;
  }
}
