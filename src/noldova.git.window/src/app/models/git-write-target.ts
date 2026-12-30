/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { GitStatus } from "@noldova/git.protocol";

// The repository an action was asked for in, with the status it showed then. The two stay together until the write, so an action that asks or reads first
// never writes to the repository the view shows by the time the person answers, nor with that one's status.
export class GitWriteTarget {
  public readonly folder: string;
  public readonly status: GitStatus;

  public constructor(folder: string, status: GitStatus) {
    this.folder = folder;
    this.status = status;
  }

  public static of(folder: string | null, status: GitStatus | null): GitWriteTarget | null {
    return Object.isNull(folder) || Object.isNull(status) ? null : new GitWriteTarget(folder, status);
  }

  public get basedOn(): string {
    return this.status.fingerprint;
  }

  // Writes once the ask gives an answer; null is a cancelled ask.
  public async askAsync<T>(ask: (target: GitWriteTarget) => Promise<T | null>, write: (target: GitWriteTarget, answer: T) => Promise<unknown>): Promise<void> {
    const answer: T | null = await ask(this);
    if (!Object.isNull(answer))
      await write(this, answer);
  }

  // The same repository's newer status while it is on the same branch and commit, for an action whose question names no file, such as a new branch.
  public renewed(newest: GitWriteTarget | null): GitWriteTarget {
    return !Object.isNull(newest) && newest.folder === this.folder && newest.status.branch === this.status.branch && newest.status.head === this.status.head ? newest : this;
  }
}
