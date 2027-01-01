/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileChange } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";

// A file's two sides as they are stored, null for one that isn't text.
export class FileSides {
  public readonly original: string | null;
  public readonly modified: string | null;
  public readonly missing: boolean;
  public readonly stagedMissing: boolean;

  public constructor(original: string | null, modified: string | null, missing: boolean, stagedMissing: boolean) {
    this.original = original;
    this.modified = modified;
    this.missing = missing;
    this.stagedMissing = stagedMissing;
  }

  public get mayChangeLineEnds(): boolean {
    return this.isCompared && [this.original, this.modified].some(t => t?.includes(Resources.carriageReturnLineFeed) === true);
  }

  // Whether the byte order mark is all that one side has and the other side is empty, which it is too when it doesn't exist.
  public get isMarkAlone(): boolean {
    return [this.original, this.modified].includes("") && [this.original, this.modified].includes(Resources.byteOrderMark);
  }

  // Whether the byte order mark was added, or removed, or null when that didn't change. The kind of change git tells is needed where the mark is alone, since
  // only a modified file had an empty side before.
  public addedMarkIn(change: FileChange | null): boolean | null {
    if (this.isMarkAlone ? change !== FileChange.Modified : !this.isCompared)
      return null;
    const [before, after] = [this.original, this.modified].map(t => t?.startsWith(Resources.byteOrderMark) === true);

    return before === after ? null : after === true;
  }

  // A side that is empty, as a new or a deleted file's is, has nothing to compare the other with.
  private get isCompared(): boolean {
    return Boolean(this.original) && Boolean(this.modified);
  }
}
