/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { GitFileItem } from "./git-file-item.ts";

export class GitFileSegment {
  public readonly key: string;
  public readonly items: readonly GitFileItem[];
  public readonly isVirtual: boolean;

  public constructor(key: string, items: readonly GitFileItem[], isVirtual: boolean) {
    this.key = key;
    this.items = items;
    this.isVirtual = isVirtual;
  }

  // Splits the lines into runs drawn only near the screen, each of more than the maximum lines with no open diff, and plain runs of everything else, so a
  // short list stays one plain run whose rows keep their elements as diffs open and close.
  public static of(items: readonly GitFileItem[], open: ReadonlySet<string>, maximum: number): readonly GitFileSegment[] {
    const segments: GitFileSegment[] = [];
    const plain: GitFileItem[] = [];
    const run: GitFileItem[] = [];
    for (const item of items)
      if (!Object.isNull(item.row) && open.has(item.row.key)) {
        GitFileSegment.closeRun(segments, plain, run, maximum);
        plain.push(item);
      } else
        run.push(item);
    GitFileSegment.closeRun(segments, plain, run, maximum);
    GitFileSegment.closePlain(segments, plain);

    return segments;
  }

  private static closeRun(segments: GitFileSegment[], plain: GitFileItem[], run: GitFileItem[], maximum: number): void {
    const first: GitFileItem | undefined = run[0];
    if (run.length <= maximum || Object.isUndefined(first))
      plain.push(...run.splice(0));
    else {
      GitFileSegment.closePlain(segments, plain);
      segments.push(new GitFileSegment(`run:${first.key}`, run.splice(0), true));
    }
  }

  private static closePlain(segments: GitFileSegment[], plain: GitFileItem[]): void {
    const first: GitFileItem | undefined = plain[0];
    if (!Object.isUndefined(first))
      segments.push(new GitFileSegment(`plain:${first.key}`, plain.splice(0), false));
  }
}
