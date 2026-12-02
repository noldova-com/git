/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";

export class WriteCheckpoint implements IWriteCheckpoint {
  public readonly id: string;
  public readonly paths: readonly string[];
  // What each path held just after a stash's apply, for its undo; null for any other write.
  public readonly applied: ReadonlyMap<string, string | null> | null;

  public constructor(id: string, paths: readonly string[], applied: ReadonlyMap<string, string | null> | null = null) {
    this.id = id;
    this.paths = paths;
    this.applied = applied;
  }
}
