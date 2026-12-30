/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// A file's two sides as they are stored, null for one that isn't text.
export class FileSides {
  public readonly original: string | null;
  public readonly modified: string | null;
  public readonly missing: boolean;

  public constructor(original: string | null, modified: string | null, missing: boolean) {
    this.original = original;
    this.modified = modified;
    this.missing = missing;
  }

  public get mayChangeLineEnds(): boolean {
    return this.isCompared && [this.original, this.modified].some(t => t?.includes(Resources.carriageReturnLineFeed) === true);
  }

  // Whether the byte order mark was added, or removed, or null when that didn't change.
  public get addedMark(): boolean | null {
    if (!this.isCompared)
      return null;
    const [before, after] = [this.original, this.modified].map(t => t?.startsWith(Resources.byteOrderMark) === true);

    return before === after ? null : after === true;
  }

  // A side that is empty, as a new or a deleted file's is, has nothing to compare the other with.
  private get isCompared(): boolean {
    return Boolean(this.original) && Boolean(this.modified);
  }
}
