/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import type { GitStatus, UndoMode } from "@noldova/git.protocol";

import type { RepositoryFolders } from "../models/repository-folders.ts";
import type { StepTimes } from "../models/step-times.ts";
import type { IWriteCheckpoint } from "./i-write-checkpoint.ts";
import type { IWriteCall } from "./i-write-call.ts";

export interface IGitWrite {
  readonly method: string;
  readonly undo: UndoMode;
  readonly checkpoint?: IWriteCheckpoint | null;
  readonly dropped?: string | null;
  /** True once the write has changed the repository, so a failure after that still records what it changed, for one undo. */
  readonly hasWritten?: boolean;
  readonly times?: StepTimes;
  /** True when the write may take the status the change monitor vouches for, in place of reading it again: one the undo journal can put back. */
  readonly isVouchable?: boolean;

  /**
   * True when `runAsync` calls `look` itself, in the turn of its git and right before it starts, as a write does whose git looks up the branch that is checked out.
   */
  readonly looksLast?: boolean;

  refuse(status: GitStatus): void;

  /** False when the write checks what it changes itself, so a status that moved elsewhere in the repository doesn't refuse it. */
  isBasedOnStatus?(folders: RepositoryFolders): boolean;

  requestAsync(folders: RepositoryFolders, status: GitStatus, call: IWriteCall, signal?: AbortSignal): Promise<IPermissionRequest | null>;

  /** What the write reads last, in its turn and before it counts as sent, so a refusal here tells an agent's tool that nothing ran. */
  prepareAsync?(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void>;

  /**
   * Writes. `look` looks up once more which repository the folder is in, and for a write with `looksLast` the whole record of what the person saw, and fails when
   * it moved; until it has passed once, nothing counts as sent. A write with `looksLast` gets one that isn't done yet, and any other that waits for anything of its
   * own calls it again right before it changes the repository or a file.
   */
  runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal, look?: () => Promise<void>): Promise<void>;
}
