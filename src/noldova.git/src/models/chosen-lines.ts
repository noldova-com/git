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
import { AlikeLines } from "./alike-lines.ts";
import { FileLine } from "./file-line.ts";
import { LineAlignment } from "./line-alignment.ts";
import type { LineGroup } from "./line-group.ts";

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
    const written = ChosenLines.placed(lines, firsts, own);
    this.written = Object.isNull(written) ? null : ChosenLines.joined(written, firsts, isMarked);
  }

  // A byte order mark stays at the text's start whichever line comes first when both sides have it, and goes with its line when only one has.
  private static joined(lines: readonly FileLine[], firsts: ReadonlySet<FileLine>, isMarked: boolean): string | null {
    if (lines.slice(0, -1).some(t => !t.text.endsWith(Resources.lineEnd)) || (!isMarked && lines.slice(1).some(t => firsts.has(t))))
      return null;
    if (!isMarked || lines.length === 0)
      return ChosenLines.textOf(lines);
    return Resources.latin1ByteOrderMark + lines.map(t => ChosenLines.unmarkedOf(t, firsts)).join("");
  }

  // The line's text without the byte order mark its side starts with; in any other line the mark is content.
  private static unmarkedOf(line: FileLine, firsts: ReadonlySet<FileLine>): string {
    return firsts.has(line) ? line.text.slice(Resources.latin1ByteOrderMark.length) : line.text;
  }

  // Reads inward from each end, so the space inside a line, however long, is never read.
  private static trimmed(text: string): string {
    let [start, end] = [0, text.length];
    while (start < end && Resources.lineEdgeSpaces.has(text.charAt(start)))
      start++;
    while (start < end && Resources.lineEdgeSpaces.has(text.charAt(end - 1)))
      end--;
    return text.slice(start, end);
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

  private static placed(lines: readonly FileLine[], firsts: ReadonlySet<FileLine>, own: string): readonly FileLine[] | null {
    const written: FileLine[] = [];
    let run: FileLine[] = [];
    for (const line of lines) {
      if (line.mark !== Resources.contextMark) {
        run.push(line);
        continue;
      }
      const placed = ChosenLines.placedRun(run, firsts, own);
      if (Object.isNull(placed))
        return null;
      for (const t of placed)
        written.push(t);
      written.push(line);
      run = [];
    }
    const last = ChosenLines.placedRun(run, firsts, own);
    return Object.isNull(last) ? null : [...written, ...last];
  }

  // A run is the lines only one side has and then the ones only the other has, so git's order doesn't tell where a line of one goes among the other's.
  // When both stay in part, the two sides' lines that say the same tell it, and between those the lines that are alike.
  private static placedRun(run: readonly FileLine[], firsts: ReadonlySet<FileLine>, own: string): readonly FileLine[] | null {
    const kept = run.filter(t => ChosenLines.stays(t, own));
    if (!ChosenLines.isJoined(kept))
      return kept;
    const [removed, added] = [run.filter(t => t.mark === Resources.removedMark), run.filter(t => t.mark === Resources.addedMark)];
    const wordsOf = (line: FileLine): string => ChosenLines.trimmed(ChosenLines.unmarkedOf(line, firsts));
    const [removedWords, addedWords] = [removed.map(wordsOf), added.map(wordsOf)];
    const linesOf = (group: LineGroup): readonly FileLine[] =>
      [...removed.slice(group.removedStart, group.removedEnd), ...added.slice(group.addedStart, group.addedEnd)];
    const placed: FileLine[] = [];
    for (const group of new LineAlignment(removedWords, addedWords).groups) {
      const isCompared = group.kind === LineGroupKind.Change && ChosenLines.isJoined(linesOf(group).filter(t => ChosenLines.stays(t, own)));
      const matches = isCompared ? new AlikeLines(removedWords, addedWords, group).matches : [[group]];
      const lines = ChosenLines.agreed(matches, linesOf, own);
      if (Object.isNull(lines))
        return null;
      for (const t of lines)
        placed.push(t);
    }
    return placed;
  }

  // The lines in the one order every match puts them in, or null when two differ or one has no sure place for a line.
  private static agreed(matches: readonly (readonly LineGroup[])[], linesOf: (group: LineGroup) => readonly FileLine[],
    own: string): readonly FileLine[] | null {
    let agreed: readonly FileLine[] | null = null;
    for (const match of matches) {
      const groups = match.map(t => ChosenLines.placedGroup(t.kind, linesOf(t), own));
      const order = groups.flatMap(t => t ?? []);
      if (groups.some(t => Object.isNull(t)) || agreed?.some((t, index) => t !== order[index]) === true)
        return null;
      agreed = order;
    }
    return agreed;
  }

  // Of two lines that say the same, the chosen one replaces the other. Elsewhere old lines come before new ones, as the person sees them.
  private static placedGroup(kind: LineGroupKind, lines: readonly FileLine[], own: string): readonly FileLine[] | null {
    const stay = lines.filter(t => ChosenLines.stays(t, own));
    if (!ChosenLines.isJoined(stay))
      return stay;
    if (kind === LineGroupKind.Pair)
      return stay.filter(t => t.isChosen);
    return kind === LineGroupKind.Unclear || lines.some(t => t.isChosen && t.mark === own) ? null : stay;
  }

  private static stays(line: FileLine, own: string): boolean {
    return (line.mark === own) !== line.isChosen;
  }

  // Whether lines of both sides are among the ones that stay: the chosen ones are the other side's.
  private static isJoined(stay: readonly FileLine[]): boolean {
    return stay.some(t => t.isChosen) && stay.some(t => !t.isChosen);
  }
}
