/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { LineChange } from "@noldova/code.editor.diff";
import { type DiffFile, type DiffLine, LineKind } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

export class GitChangeLines {
  public static of(file: DiffFile, change: LineChange): readonly number[] {
    const lines: readonly DiffLine[] = file.hunks.flatMap(t => t.lines);
    const ending: readonly number[] = GitChangeLines.endingOf(lines, change);

    return lines.flatMap((t, index) => GitChangeLines.holds(t, change) || ending.includes(index) ? [index] : []);
  }

  private static endingOf(lines: readonly DiffLine[], change: LineChange): readonly number[] {
    const removed: number = lines.findIndex(t => t.kind === LineKind.Removed && t.oldNumber === change.originalStart);
    const added: number = lines.findIndex(t => t.kind === LineKind.Added && t.newNumber === change.modifiedStart);
    const pair: readonly DiffLine[] = [...lines.slice(removed, removed + 1), ...lines.slice(added, added + 1)];
    const isMarked: boolean = [removed + 1, added + 1].some(t => lines.slice(t, t + 1).some(u => u.kind === LineKind.NoNewlineAtEnd));
    const isEnding: boolean = removed >= 0 && added >= 0 && isMarked && new Set(pair.map(t => t.text.replace(Resources.trailingCarriageReturnPattern, ""))).size === 1;

    return isEnding ? [removed, added] : [];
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
