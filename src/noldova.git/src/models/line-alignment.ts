/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { LineGroupKind } from "../enums/line-group-kind.ts";
import { Resources } from "../resources.ts";
import { LineGroup } from "./line-group.ts";

// The two sides of a block of changes, matched by as many lines that say the same as there can be, in both sides' order.
// Only two lines that stand for each other in every such match are a pair; the lines between two pairs that another match would join are unclear.
export class LineAlignment {
  public readonly groups: readonly LineGroup[];

  public constructor(removed: readonly string[], added: readonly string[]) {
    const whole = new LineGroup(LineGroupKind.Unclear, 0, removed.length, 0, added.length);
    this.groups = (removed.length + 1) * (added.length + 1) > Resources.maximumAlignedCells ? [whole] : whole.cutAt(LineAlignment.pairsOf(removed, added));
  }

  // For each place in the longest match, the one pair of lines it can hold there, or null when it can hold others too.
  private static pairsOf(removed: readonly string[], added: readonly string[]): readonly (LineGroup | null)[] {
    const width = added.length + 1;
    const before = LineAlignment.lengthsOf(removed, added);
    const after = LineAlignment.lengthsOf(removed.toReversed(), added.toReversed());
    const longest = Number(before.at(-1));
    const pairs = new Map<number, LineGroup | null>();
    for (const [row, line] of removed.entries())
      for (const [column, other] of added.entries()) {
        const place = Number(before[row * width + column]);
        if (line === other && place + 1 + Number(after[(removed.length - row - 1) * width + added.length - column - 1]) === longest)
          pairs.set(place, pairs.has(place) ? null : new LineGroup(LineGroupKind.Pair, row, row + 1, column, column + 1));
      }
    return [...pairs].toSorted(([place], [other]) => place - other).map(([, pair]) => pair);
  }

  // How many lines the longest match has within the first lines of each side, for every count of them, the removed side's counts one after the other.
  private static lengthsOf(removed: readonly string[], added: readonly string[]): Uint16Array {
    const width = added.length + 1;
    const lengths = new Uint16Array((removed.length + 1) * width);
    for (const [row, line] of removed.entries())
      for (const [column, other] of added.entries()) {
        const above = row * width + column;
        lengths[above + width + 1] = line === other ? Number(lengths[above]) + 1 : Math.max(Number(lengths[above + 1]), Number(lengths[above + width]));
      }
    return lengths;
  }
}
