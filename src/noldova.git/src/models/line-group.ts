/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { LineGroupKind } from "../enums/line-group-kind.ts";

// Lines of the two sides of a block that stand at one place of it, each range counted from 0 and ending before its end.
export class LineGroup {
  public readonly kind: LineGroupKind;
  public readonly removedStart: number;
  public readonly removedEnd: number;
  public readonly addedStart: number;
  public readonly addedEnd: number;

  public constructor(kind: LineGroupKind, removedStart: number, removedEnd: number, addedStart: number, addedEnd: number) {
    this.kind = kind;
    this.removedStart = removedStart;
    this.removedEnd = removedEnd;
    this.addedStart = addedStart;
    this.addedEnd = addedEnd;
  }

  // The group cut at each pair it holds, in order.
  // The lines between two pairs are a change, or unclear where a null among the pairs says another match joins them.
  public cutAt(pairs: readonly (LineGroup | null)[]): readonly LineGroup[] {
    const groups: LineGroup[] = [];
    let [removedStart, addedStart] = [this.removedStart, this.addedStart];
    let kind: LineGroupKind = LineGroupKind.Change;
    for (const pair of pairs) {
      if (Object.isNull(pair)) {
        kind = LineGroupKind.Unclear;
        continue;
      }
      groups.push(new LineGroup(kind, removedStart, pair.removedStart, addedStart, pair.addedStart), pair);
      [removedStart, addedStart] = [pair.removedEnd, pair.addedEnd];
      kind = LineGroupKind.Change;
    }
    return [...groups, new LineGroup(kind, removedStart, this.removedEnd, addedStart, this.addedEnd)];
  }
}
