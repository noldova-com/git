/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IPermissionRequest } from "@noldova/desktop.runtime";
import type { GitStatus, UndoMode } from "@noldova/git.protocol";

import type { WriteComparison } from "../enums/write-comparison.ts";
import type { RefSnapshot } from "../models/ref-snapshot.ts";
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

  /** What the write compares once more right before it changes anything: the whole status, unless it says that less is enough. */
  readonly comparison?: WriteComparison;

  refuse(status: GitStatus): void;

  /**
   * The keys of the paths whose staged versions the write replaces, none for one that compares its file itself or touches none, or null when it takes everything that is
   * staged. Such a write is refused at its start only when one of those, the repository, the branch, its commit or the operation in progress moved since the status it is
   * based on, and not when another file changed. Without an answer the whole status has to be the same.
   */
  takesStaged?(status: GitStatus): readonly string[] | null | undefined;

  /** False when the write checks what it changes itself, so a status that moved elsewhere in the repository doesn't refuse it. */
  isBasedOnStatus?(folders: RepositoryFolders): boolean;

  /** Whether the local branches that differ between the two are all ones the write may change, without which it has no undo: by default, the one that was checked out. */
  isOwn?(before: RefSnapshot, after: RefSnapshot): boolean;

  requestAsync(folders: RepositoryFolders, status: GitStatus, call: IWriteCall, signal?: AbortSignal): Promise<IPermissionRequest | null>;

  /** What the write reads last, in its turn and before it counts as sent, so a refusal here tells an agent's tool that nothing ran. */
  prepareAsync?(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void>;

  /**
   * Writes. Everything that takes time comes first. Right before each run of git that changes the repository, the program runner compares what the person saw and the
   * repository once more through `WriteGuard`, and a write that changes files itself calls that right before it does; until it has passed once, nothing counts as sent.
   */
  runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void>;
}
