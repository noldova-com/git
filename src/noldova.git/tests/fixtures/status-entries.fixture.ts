/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ConflictKind, type FileState, StatusEntry, type SubmoduleStatus } from "@noldova/git.protocol";

export class StatusEntries {
  public static of(path: string, index: FileState, worktree: FileState, conflict: ConflictKind | null = null, submodule: SubmoduleStatus | null = null): StatusEntry {
    return new StatusEntry(path, undefined, null, undefined, index, worktree, conflict, submodule, null, null);
  }
}
