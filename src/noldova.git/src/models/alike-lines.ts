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
// Only two lines that stand for each other in every match as good are alike for sure, and in a change too large to compare nothing is.
export class AlikeLines {
  public readonly groups: readonly LineGroup[];

  public constructor(removed: readonly string[], added: readonly string[], change: LineGroup) {
    const matches = LineMatcher.match(removed.slice(change.removedStart, change.removedEnd).map(t => AlikeLines.textOf(t)),
      added.slice(change.addedStart, change.addedEnd).map(t => AlikeLines.textOf(t)));
    this.groups = change.cutAt(Object.isNull(matches) ? [null] : matches.map(t => {
      const [row, column] = [change.removedStart + t.original, change.addedStart + t.modified];
      return t.isCertain ? new LineGroup(LineGroupKind.Alike, row, row + 1, column, column + 1) : null;
    }));
  }

  // The text a person reads, since a letter of more than one byte is one part of a word there.
  private static textOf(bytes: string): string {
    return Buffer.from(bytes, Resources.latin1Encoding).toString();
  }
}
