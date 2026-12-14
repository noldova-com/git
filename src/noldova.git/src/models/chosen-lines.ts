/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

interface IFileLine {
  readonly mark: string;
  readonly text: string;
  readonly isChosen: boolean;
}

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
  private static joined(lines: readonly IFileLine[], firsts: ReadonlySet<IFileLine>, isMarked: boolean): string | null {
    if (lines.slice(0, -1).some(t => !t.text.endsWith(Resources.lineEnd)) || (!isMarked && lines.slice(1).some(t => firsts.has(t))))
      return null;
    if (!isMarked || lines.length === 0)
      return ChosenLines.textOf(lines);
    return ChosenLines.BYTE_ORDER_MARK + lines.map(t => firsts.has(t) ? t.text.slice(ChosenLines.BYTE_ORDER_MARK.length) : t.text).join("");
  }

  private static linesOf(rows: readonly string[], chosen: ReadonlySet<number>): readonly IFileLine[] {
    return rows.flatMap((row, index) => {
      if (row.startsWith(Resources.noteMark))
        return [];
      const isCut = rows.slice(index + 1, index + 2).some(t => t.startsWith(Resources.noteMark));
      return [{ mark: row.slice(0, 1), text: isCut ? row.slice(1, -Resources.lineEnd.length) : row.slice(1), isChosen: chosen.has(index) }];
    });
  }

  private static textOf(lines: readonly IFileLine[]): string {
    return lines.map(t => t.text).join("");
  }

  private static placed(lines: readonly IFileLine[], own: string): readonly IFileLine[] | null {
    const written: IFileLine[] = [];
    let run: IFileLine[] = [];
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

  // A run is the lines one side has and then the ones the other has in their place, so git's order doesn't tell where a line of one goes among the other's.
  private static placedRun(run: readonly IFileLine[], own: string): readonly IFileLine[] | null {
    const [ownLines, otherLines] = [run.filter(t => t.mark === own), run.filter(t => t.mark !== own)];
    const [kept, added] = [ownLines.filter(t => !t.isChosen), otherLines.filter(t => t.isChosen)];
    if (kept.length === 0 || added.length === 0)
      return [...kept, ...added];
    if (kept.length === ownLines.length)
      return ChosenLines.isAppended(otherLines, added.length, kept.length) ? [...kept, ...added] : null;
    const [ownParts, otherParts] = [ChosenLines.partsOf(ownLines), ChosenLines.partsOf(otherLines)];
    if (ownParts.length !== otherParts.length || (ChosenLines.hasLoneGap(ownParts, otherParts) && ChosenLines.hasLoneGap(otherParts, ownParts)))
      return null;
    return ownParts.flatMap((part, index) => index % 2 === 0 ? part : ChosenLines.partAt(otherParts, index));
  }

  // Lines added while every line here stays go after all of these only when they end the run and a line left out stands for each one that stays.
  private static isAppended(otherLines: readonly IFileLine[], addedCount: number, keptCount: number): boolean {
    return otherLines.slice(-addedCount).every(t => t.isChosen) && otherLines.length - addedCount >= keptCount;
  }

  // Lines left as they are at the even places, and chosen ones at the odd.
  private static partsOf(lines: readonly IFileLine[]): readonly (readonly IFileLine[])[] {
    let part: IFileLine[] = [];
    const parts: IFileLine[][] = [part];
    for (const line of lines) {
      if (line.isChosen !== (parts.length % 2 === 0)) {
        part = [];
        parts.push(part);
      }
      part.push(line);
    }
    return parts.length % 2 === 0 ? [...parts, []] : parts;
  }

  // Whether lines left as they are stand where the other side has none: when both sides have such a place, the chosen lines don't stand for each other.
  private static hasLoneGap(parts: readonly (readonly IFileLine[])[], others: readonly (readonly IFileLine[])[]): boolean {
    return parts.some((part, index) => index % 2 === 0 && part.length > 0 && ChosenLines.partAt(others, index).length === 0);
  }

  private static partAt(parts: readonly (readonly IFileLine[])[], index: number): readonly IFileLine[] {
    return parts.slice(index, index + 1).flat();
  }
}
