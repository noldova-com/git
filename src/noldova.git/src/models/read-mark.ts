/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { WatchedWorktree } from "./watched-worktree.ts";

// Where a worktree's watch stood when a status read began: which watch it was, the module's writes and the changes it had noticed by then, and when.
export class ReadMark {
  public readonly watch: WatchedWorktree | null;
  public readonly generation: number;
  public readonly noticed: number;
  public readonly startedAt: number;

  public constructor(watch: WatchedWorktree | null, generation: number, noticed: number, startedAt: number) {
    this.watch = watch;
    this.generation = generation;
    this.noticed = noticed;
    this.startedAt = startedAt;
  }
}
