/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { FileLine } from "./file-line.ts";

// The index's text with the chosen lines of a whole file's diff staged or unstaged, one character to a byte.
export class ChosenLines {
  private static readonly BYTE_ORDER_MARK: string = Buffer.from(Resources.byteOrderMark, Resources.utf8Encoding).toString(Resources.latin1Encoding);

  public readonly index: string;
  // Null when the lines left as they are leave more than one place for the chosen ones.
  public readonly written: string | null;

  public constructor(rows: readonly string[], chosen: ReadonlySet<number>, staged: boolean) {
    const [own, other] = staged ? [Resources.addedMark, Resources.removedMark] : [Resources.removedMark, Resources.addedMark];
    const lines = ChosenLines.linesOf(rows, chosen);
    const [ownLines, otherLines] = [lines.filter(t => t.mark !== other), lines.filter(t => t.mark !== own)];
    this.index = ChosenLines.textOf(ownLines);
    const firsts = new Set([...ownLines.slice(0, 1), ...otherLines.slice(0, 1)].filter(t => t.text.startsWith(ChosenLines.BYTE_ORDER_MARK)));
    const isMarked = this.index.startsWith(ChosenLines.BYTE_ORDER_MARK) && ChosenLines.textOf(otherLines).startsWith(ChosenLines.BYTE_ORDER_MARK);
    const written = ChosenLines.placed(lines, own);
    this.written = Object.isNull(written) ? null : ChosenLines.joined(written, firsts, isMarked);
  }

  // A byte order mark stays at the text's start whichever line comes first when both sides have it, and goes with its line when only one has.
  private static joined(lines: readonly FileLine[], firsts: ReadonlySet<FileLine>, isMarked: boolean): string {
    if (!isMarked || lines.length === 0)
      return ChosenLines.textOf(lines);
    return ChosenLines.BYTE_ORDER_MARK + lines.map(t => firsts.has(t) ? t.text.slice(ChosenLines.BYTE_ORDER_MARK.length) : t.text).join("");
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

  // A run is the lines only one side has and then the ones only the other has, so git's order doesn't tell where a line of one goes among the other's:
  // chosen lines have one sure place only when none of the index's own lines of the run stays.
  private static placedRun(run: readonly FileLine[], own: string): readonly FileLine[] | null {
    const kept = run.filter(t => t.mark === own && !t.isChosen);
    const added = run.filter(t => t.mark !== own && t.isChosen);
    return kept.length > 0 && added.length > 0 ? null : [...kept, ...added];
  }
}
