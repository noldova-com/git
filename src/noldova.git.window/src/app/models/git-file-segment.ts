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
    let plain: GitFileItem[] = [];
    let run: GitFileItem[] = [];
    const flush = (): void => {
      const first: GitFileItem | undefined = plain[0];
      if (!Object.isUndefined(first))
        segments.push(new GitFileSegment(`plain:${first.key}`, plain, false));
      plain = [];
    };
    const close = (): void => {
      const first: GitFileItem | undefined = run[0];
      if (run.length <= maximum || Object.isUndefined(first))
        plain.push(...run);
      else {
        flush();
        segments.push(new GitFileSegment(`run:${first.key}`, run, true));
      }
      run = [];
    };
    for (const item of items)
      if (!Object.isNull(item.row) && open.has(item.row.key)) {
        close();
        plain.push(item);
      } else
        run.push(item);
    close();
    flush();
    return segments;
  }
}
