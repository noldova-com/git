/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { GitStatus } from "@noldova/git.protocol";

import type { ReadMark } from "./read-mark.ts";

// The last status read of a watched worktree that nothing moved while it ran, where the watch stood when it began, and when it ended.
export class SeenStatus {
  public readonly status: GitStatus;
  public readonly mark: ReadMark;
  public readonly readAt: number;

  public constructor(status: GitStatus, mark: ReadMark, readAt: number) {
    this.status = status;
    this.mark = mark;
    this.readAt = readAt;
  }

  public get took(): number {
    return this.readAt - this.mark.startedAt;
  }
}
