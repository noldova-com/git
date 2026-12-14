/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { LineGroupKind } from "../enums/line-group-kind.ts";
import { Resources } from "../resources.ts";
import { FileLine } from "./file-line.ts";
import { LineAlignment } from "./line-alignment.ts";

// The index's text with the chosen lines of a whole file's diff staged or unstaged, one character to a byte.
export class ChosenLines {
  public readonly index: string;
  // Null when a chosen line has no one sure place.
  public readonly written: string | null;

  public constructor(rows: readonly string[], chosen: ReadonlySet<number>, staged: boolean) {
    const [own, other] = staged ? [Resources.addedMark, Resources.removedMark] : [Resources.removedMark, Resources.addedMark];
    const lines = ChosenLines.linesOf(rows, chosen);
    const [ownLines, otherLines] = [lines.filter(t => t.mark !== other), lines.filter(t => t.mark !== own)];
    this.index = ChosenLines.textOf(ownLines);
    const firsts = new Set([...ownLines.slice(0, 1), ...otherLines.slice(0, 1)].filter(t => t.text.startsWith(Resources.latin1ByteOrderMark)));
    const isMarked = this.index.startsWith(Resources.latin1ByteOrderMark) && ChosenLines.textOf(otherLines).startsWith(Resources.latin1ByteOrderMark);
    const written = ChosenLines.placed(lines, own);
    this.written = Object.isNull(written) ? null : ChosenLines.joined(written, firsts, isMarked);
  }

  // A byte order mark stays at the text's start whichever line comes first when both sides have it, and goes with its line when only one has.
  private static joined(lines: readonly FileLine[], firsts: ReadonlySet<FileLine>, isMarked: boolean): string | null {
    if (lines.slice(0, -1).some(t => !t.text.endsWith(Resources.lineEnd)) || (!isMarked && lines.slice(1).some(t => firsts.has(t))))
      return null;
    if (!isMarked || lines.length === 0)
      return ChosenLines.textOf(lines);
    return Resources.latin1ByteOrderMark + lines.map(t => firsts.has(t) ? t.text.slice(Resources.latin1ByteOrderMark.length) : t.text).join("");
  }

  private static linesOf(rows: readonly string[], chosen: ReadonlySet<number>): readonly FileLine[] {
    return rows.flatMap((row, index) => {
      if (row.startsWith(Resources.noteMark))
        return [];
      const isCut = rows.slice(index + 1, index + 2).some(t => t.startsWith(Resources.noteMark));
      return [new FileLine(row.slice(0, 1), isCut ? row.slice(1, -Resources.lineEnd.length) : row.slice(1), chosen.has(index))];
    });
  }

  private static textOf(lines: readonly FileLine[]): string {
    return lines.map(t => t.text).join("");
  }

  private static placed(lines: readonly FileLine[], own: string): readonly FileLine[] | null {
    const written: FileLine[] = [];
    let run: FileLine[] = [];
    for (const line of lines) {
      if (line.mark !== Resources.contextMark) {
        run.push(line);
        continue;
      }
      const placed = ChosenLines.placedRun(run, own);
      if (Object.isNull(placed))
        return null;
      for (const t of placed)
        written.push(t);
      written.push(line);
      run = [];
    }
    const last = ChosenLines.placedRun(run, own);
    return Object.isNull(last) ? null : [...written, ...last];
  }

  // A run is the lines only one side has and then the ones only the other has, so git's order doesn't tell where a line of one goes among the other's.
  // When both stay in part, the two sides' lines that say the same tell it.
  private static placedRun(run: readonly FileLine[], own: string): readonly FileLine[] | null {
    const isKept = (line: FileLine): boolean => (line.mark === own) !== line.isChosen;
    const kept = run.filter(isKept);
    if (kept.every(t => t.mark === own) || kept.every(t => t.mark !== own))
      return kept;
    const [removed, added] = [run.filter(t => t.mark === Resources.removedMark), run.filter(t => t.mark === Resources.addedMark)];
    const placed: FileLine[] = [];
    for (const group of new LineAlignment(removed.map(t => t.words), added.map(t => t.words)).groups) {
      const lines = [...removed.slice(group.removedStart, group.removedEnd), ...added.slice(group.addedStart, group.addedEnd)];
      const stay = lines.filter(isKept);
      const isJoined = stay.some(t => t.isChosen) && stay.some(t => !t.isChosen);
      if (isJoined && (group.kind === LineGroupKind.Unclear || (group.kind === LineGroupKind.Change && lines.some(t => t.isChosen && t.mark === own))))
        return null;
      // Of two lines that say the same, the chosen one replaces the other. Elsewhere old lines come before new ones, as the person sees them.
      for (const t of isJoined && group.kind === LineGroupKind.Pair ? stay.filter(u => u.isChosen) : stay)
        placed.push(t);
    }
    return placed;
  }
}
