/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type DiffFile, type DiffHunk, type DiffLine, FileChange, LineKind } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";

// A change of the byte order mark at a file's start and, at most, of its first line's ending.
export class ByteOrderMarkChange {
  // The mark's bytes as a diff parsed as Latin-1 has them, where each byte is a character of its own, so no two different lines read the same.
  private static readonly MARK: string = Buffer.from(Resources.byteOrderMark).toString(Resources.latin1Encoding);

  public readonly lineEnds: boolean;

  public constructor(lineEnds: boolean) {
    this.lineEnds = lineEnds;
  }

  // The change when it's all that the diff, parsed as Latin-1, has, otherwise null.
  public static of(file: DiffFile): ByteOrderMarkChange | null {
    const [hunk, ...others] = file.hunks;
    if (Object.isUndefined(hunk) || others.length > 0 || file.truncated)
      return null;
    const lines = hunk.lines.filter(t => t.kind !== LineKind.NoNewlineAtEnd);
    const [removed, added, ...rest] = lines;
    if (Object.isUndefined(removed) || rest.length > 0)
      return null;
    if (Object.isUndefined(added))
      return file.change === FileChange.Modified && ByteOrderMarkChange.isMarkAlone(hunk, removed) ? new ByteOrderMarkChange(false) : null;
    if (hunk.oldStart !== 1 || hunk.newStart !== 1 || hunk.lines.length === Resources.linesWithOneUnended)
      return null;

    return ByteOrderMarkChange.ofLines(removed.text, added.text, hunk.lines.length === lines.length);
  }

  private static ofLines(removed: string, added: string, isEnded: boolean): ByteOrderMarkChange | null {
    const [before, after] = [removed, added].map(t => t.startsWith(ByteOrderMarkChange.MARK) ? t.slice(ByteOrderMarkChange.MARK.length) : t);
    if (Object.isUndefined(before) || Object.isUndefined(after) || (before.length === removed.length) === (after.length === added.length))
      return null;
    if (before === after)
      return new ByteOrderMarkChange(false);

    // Without a line feed after it, a carriage return is the line's own text, and before one only the last is its ending.
    return isEnded && ByteOrderMarkChange.withoutReturn(before) === ByteOrderMarkChange.withoutReturn(after) ? new ByteOrderMarkChange(true) : null;
  }

  private static withoutReturn(text: string): string {
    return text.endsWith(Resources.carriageReturn) ? text.slice(0, -Resources.carriageReturn.length) : text;
  }

  // Whether an empty file got nothing but the mark, or a file with nothing but the mark became empty: a first line with no end is the whole file.
  private static isMarkAlone(hunk: DiffHunk, line: DiffLine): boolean {
    return line.text === ByteOrderMarkChange.MARK && hunk.lines.length === Resources.lineWithoutEnd && (line.kind === LineKind.Added ? hunk.newStart : hunk.oldStart) === 1;
  }
}
