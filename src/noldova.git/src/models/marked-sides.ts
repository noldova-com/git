/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { FileText } from "./file-text.ts";

// A text with conflicts as each side has it: the whole text with that side of every conflict, and the base of each conflict that shows one.
export class MarkedSides {
  public readonly ours: string;
  public readonly theirs: string;
  public readonly bases: readonly string[];

  public constructor(ours: string, theirs: string, bases: readonly string[]) {
    this.ours = ours;
    this.theirs = theirs;
    this.bases = bases;
  }

  // Whether both are one merge, whatever their conflicts' style and extent, their labels and their line ends. A style without bases says nothing of them.
  public isSameAs(merge: MarkedSides): boolean {
    return MarkedSides.isSame([this.ours, this.theirs], [merge.ours, merge.theirs]) && (this.bases.length === 0 || MarkedSides.isSame(this.bases, merge.bases));
  }

  private static isSame(texts: readonly string[], others: readonly string[]): boolean {
    return texts.length === others.length && texts.every((t, i) => FileText.withLineFeeds(t) === FileText.withLineFeeds(others[i] ?? ""));
  }
}
