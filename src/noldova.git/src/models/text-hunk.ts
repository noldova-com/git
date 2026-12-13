/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// The one hunk that turns a text into another, its bytes read as Latin-1 characters, with git's lines of context around it.
export class TextHunk {
  public static of(before: string, after: string): Buffer {
    const [oldLines, newLines] = [TextHunk.linesOf(before), TextHunk.linesOf(after)];
    const shortest = Math.min(oldLines.length, newLines.length);
    let same = 0;
    while (same < shortest && oldLines[same] === newLines[same])
      same++;
    let sameEnd = 0;
    while (sameEnd < shortest - same && oldLines[oldLines.length - 1 - sameEnd] === newLines[newLines.length - 1 - sameEnd])
      sameEnd++;
    const start = Math.max(same - Resources.contextLineCount, 0);
    const tail = Math.max(sameEnd - Resources.contextLineCount, 0);
    const oldHunk = oldLines.slice(start, oldLines.length - tail);
    const newHunk = newLines.slice(start, newLines.length - tail);
    return Buffer.from([
      Resources.formatHunkHeader(TextHunk.startOf(start, oldHunk.length), oldHunk.length, TextHunk.startOf(start, newHunk.length), newHunk.length),
      ...TextHunk.markedWith(Resources.contextMark, oldLines.slice(start, same)),
      ...TextHunk.markedWith(Resources.removedMark, oldLines.slice(same, oldLines.length - sameEnd)),
      ...TextHunk.markedWith(Resources.addedMark, newLines.slice(same, newLines.length - sameEnd)),
      ...TextHunk.markedWith(Resources.contextMark, oldLines.slice(oldLines.length - sameEnd, oldLines.length - tail))
    ].join(""), Resources.latin1Encoding);
  }

  // Git counts a side's lines from 1, and from 0 when the side has none.
  private static startOf(start: number, count: number): string {
    return String(count === 0 ? start : start + 1);
  }

  private static markedWith(mark: string, lines: readonly string[]): readonly string[] {
    return lines.map(t => `${mark}${t}${t.endsWith(Resources.lineEnd) ? "" : Resources.noLineEndMark}`);
  }

  private static linesOf(text: string): readonly string[] {
    return text.match(Resources.gitLinePattern) ?? [];
  }
}
