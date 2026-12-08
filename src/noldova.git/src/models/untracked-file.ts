/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { LineCounts, StatusEntry } from "@noldova/git.protocol";

export class UntrackedFile {
  public readonly entry: StatusEntry;
  public readonly file: string;
  public readonly size: number | null;
  public readonly counts: LineCounts | null;

  public constructor(entry: StatusEntry, file: string, size: number | null, counts: LineCounts | null = null) {
    this.entry = entry;
    this.file = file;
    this.size = size;
    this.counts = counts;
  }

  public withSize(size: number | null): UntrackedFile {
    return new UntrackedFile(this.entry, this.file, size, this.counts);
  }

  public withCounts(counts: LineCounts | null): UntrackedFile {
    return new UntrackedFile(this.entry, this.file, this.size, counts);
  }
}
