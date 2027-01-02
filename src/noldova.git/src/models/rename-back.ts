/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The git command that gives a renamed branch its old name back, with the ref it takes and the commit that one has to be at.
export class RenameBack {
  public readonly ref: string;
  public readonly commit: string | null;
  public readonly command: readonly string[];

  public constructor(ref: string, commit: string | null, command: readonly string[]) {
    this.ref = ref;
    this.commit = commit;
    this.command = command;
  }
}
