/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class LineMatches {
  public static of(old: readonly string[], lines: readonly string[]): ReadonlySet<number> {
    const offset = Resources.lineDiffEdits + 1;
    const ends: number[] = new Array<number>(2 * offset + 1).fill(0);
    const trace: (readonly number[])[] = [];
    for (let edits = 0; edits <= Resources.lineDiffEdits; edits++) {
      trace.push([...ends]);
      for (let diagonal = -edits; diagonal <= edits; diagonal += 2) {
        let x = LineMatches.start(ends, offset, diagonal, edits);
        let y = x - diagonal;
        while (x < old.length && y < lines.length && old[x] === lines[y]) {
          x++;
          y++;
        }
        ends[offset + diagonal] = x;
        if (x >= old.length && y >= lines.length)
          return LineMatches.matched(trace, offset, x, y);
      }
    }
    return new Set<number>();
  }

  private static start(ends: readonly number[], offset: number, diagonal: number, edits: number): number {
    return LineMatches.isDown(ends, offset, diagonal, edits) ? Number(ends[offset + diagonal + 1]) : Number(ends[offset + diagonal - 1]) + 1;
  }

  private static isDown(ends: readonly number[], offset: number, diagonal: number, edits: number): boolean {
    return diagonal === -edits || (diagonal !== edits && Number(ends[offset + diagonal - 1]) < Number(ends[offset + diagonal + 1]));
  }

  private static matched(trace: readonly (readonly number[])[], offset: number, endX: number, endY: number): ReadonlySet<number> {
    const kept = new Set<number>();
    let x = endX;
    let y = endY;
    for (const [edits, ends] of [...trace.entries()].reverse()) {
      const diagonal = x - y;
      const previous = LineMatches.isDown(ends, offset, diagonal, edits) ? diagonal + 1 : diagonal - 1;
      const previousX = Number(ends[offset + previous]);
      const previousY = previousX - previous;
      while (x > previousX && y > previousY) {
        x--;
        y--;
        kept.add(y);
      }
      x = previousX;
      y = previousY;
    }
    return kept;
  }
}
