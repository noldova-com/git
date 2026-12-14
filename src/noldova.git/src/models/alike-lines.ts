/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { LineMatcher } from "@noldova/diff";

import { LineGroupKind } from "../enums/line-group-kind.ts";
import { Resources } from "../resources.ts";
import { LineGroup } from "./line-group.ts";

// The lines of a change, where no two say the same, matched by the rule the diff view lines up a reworked line by: it stands for the one it came from.
// Where several matches are as good, the two outermost: every other one puts each line between the places these two give it.
export class AlikeLines {
  // The change cut by each match, or the whole change as unclear when it's too large to compare.
  public readonly matches: readonly (readonly LineGroup[])[];

  public constructor(removed: readonly string[], added: readonly string[], change: LineGroup) {
    const bounds = LineMatcher.bounds(removed.slice(change.removedStart, change.removedEnd).map(t => AlikeLines.textOf(t)),
      added.slice(change.addedStart, change.addedEnd).map(t => AlikeLines.textOf(t)));
    this.matches = Object.isNull(bounds) ? [change.cutAt([null])] : [bounds.earliest, bounds.latest].map(match => change.cutAt(match.map(t => {
      const [row, column] = [change.removedStart + t.original, change.addedStart + t.modified];
      return new LineGroup(LineGroupKind.Alike, row, row + 1, column, column + 1);
    })));
  }

  // The text a person reads, since a letter of more than one byte is one part of a word there.
  private static textOf(bytes: string): string {
    return Buffer.from(bytes, Resources.latin1Encoding).toString();
  }
}
