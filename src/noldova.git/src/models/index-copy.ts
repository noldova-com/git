/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A private copy of a worktree's index, refreshed by git, with the mark of the index it was made from.
export class IndexCopy {
  public readonly file: string;
  public readonly mark: string;

  public constructor(file: string, mark: string) {
    this.file = file;
    this.mark = mark;
  }
}
