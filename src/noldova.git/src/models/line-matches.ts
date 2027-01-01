/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class LineMatches {
  public static of(old: readonly string[], lines: readonly string[]): ReadonlyMap<number, number> {
    let start = 0;
    while (start < old.length && start < lines.length && old[start] === lines[start])
      start++;
    let end = 0;
    while (end < old.length - start && end < lines.length - start && old[old.length - 1 - end] === lines[lines.length - 1 - end])
      end++;
    const oldMiddle = old.slice(start, old.length - end);
    const middle = lines.slice(start, lines.length - end);
    const kept = LineMatches.diff(oldMiddle, middle) ?? LineMatches.byContent(oldMiddle, middle);
    return new Map<number, number>([
      ...Array.from({ length: start }, (_, i) => [i, i] as const),
      ...[...kept].map(([to, from]) => [to + start, from + start] as const),
      ...Array.from({ length: end }, (_, i) => [lines.length - end + i, old.length - end + i] as const)
    ]);
  }

  private static diff(old: readonly string[], lines: readonly string[]): ReadonlyMap<number, number> | null {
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
    return null;
  }

  private static byContent(old: readonly string[], lines: readonly string[]): ReadonlyMap<number, number> {
    const left = new Map<string, number[]>();
    for (const [i, line] of [...old.entries()].reverse()) {
      const positions = left.get(line) ?? [];
      positions.push(i);
      left.set(line, positions);
    }
    const kept = new Map<number, number>();
    for (const [i, line] of lines.entries()) {
      const position = left.get(line)?.pop();
      if (!Object.isUndefined(position))
        kept.set(i, position);
    }
    return kept;
  }

  private static start(ends: readonly number[], offset: number, diagonal: number, edits: number): number {
    return LineMatches.isDown(ends, offset, diagonal, edits) ? Number(ends[offset + diagonal + 1]) : Number(ends[offset + diagonal - 1]) + 1;
  }

  private static isDown(ends: readonly number[], offset: number, diagonal: number, edits: number): boolean {
    return diagonal === -edits || (diagonal !== edits && Number(ends[offset + diagonal - 1]) < Number(ends[offset + diagonal + 1]));
  }

  private static matched(trace: readonly (readonly number[])[], offset: number, endX: number, endY: number): ReadonlyMap<number, number> {
    const kept = new Map<number, number>();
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
        kept.set(y, x);
      }
      x = previousX;
      y = previousY;
    }
    return kept;
  }
}
