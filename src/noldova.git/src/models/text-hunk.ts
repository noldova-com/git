/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

// The one hunk that turns a text into another, with every other line of the text as context, so git refuses it when any of those lines has changed or moved.
// Lines added after the text's end don't refuse it, and stay.
export class TextHunk {
  public static of(before: string, after: string, encoding: BufferEncoding): Buffer {
    const [oldLines, newLines] = [TextHunk.linesOf(before), TextHunk.linesOf(after)];
    const shortest = Math.min(oldLines.length, newLines.length);
    let same = 0;
    while (same < shortest && oldLines[same] === newLines[same])
      same++;
    let sameEnd = 0;
    while (sameEnd < shortest - same && oldLines[oldLines.length - 1 - sameEnd] === newLines[newLines.length - 1 - sameEnd])
      sameEnd++;
    return Buffer.from([
      Resources.formatHunkHeader(TextHunk.startOf(oldLines), oldLines.length, TextHunk.startOf(newLines), newLines.length),
      ...TextHunk.markedWith(Resources.contextMark, oldLines.slice(0, same)),
      ...TextHunk.markedWith(Resources.removedMark, oldLines.slice(same, oldLines.length - sameEnd)),
      ...TextHunk.markedWith(Resources.addedMark, newLines.slice(same, newLines.length - sameEnd)),
      ...TextHunk.markedWith(Resources.contextMark, oldLines.slice(oldLines.length - sameEnd))
    ].join(""), encoding);
  }

  // Git counts a side's lines from 1, and from 0 when the side has none.
  private static startOf(lines: readonly string[]): string {
    return String(Math.min(lines.length, 1));
  }

  private static markedWith(mark: string, lines: readonly string[]): readonly string[] {
    return lines.map(t => `${mark}${t}${t.endsWith(Resources.lineEnd) ? "" : Resources.noLineEndMark}`);
  }

  private static linesOf(text: string): readonly string[] {
    return Array.from(text.matchAll(Resources.gitLinePattern), t => t[0]);
  }
}
