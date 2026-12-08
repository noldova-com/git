/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { StatusEntry } from "@noldova/git.protocol";

export class UntrackedFile {
  public readonly entry: StatusEntry;
  public readonly file: string;
  public readonly size: number | null;

  public constructor(entry: StatusEntry, file: string, size: number | null) {
    this.entry = entry;
    this.file = file;
    this.size = size;
  }

  public withSize(size: number | null): UntrackedFile {
    return new UntrackedFile(this.entry, this.file, size);
  }
}
