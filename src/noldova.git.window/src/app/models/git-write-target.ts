/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitSeenRepository, type GitStatus } from "@noldova/git.protocol";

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

  // The repository, branch and commit the question was asked for, for an action that changed files don't matter to, such as a new branch.
  public get seen(): GitSeenRepository {
    return GitSeenRepository.of(this.status);
  }

  // Also where the action's button said it goes, for a push; null for a branch with no upstream, whose Publish names no place.
  public get seenRemote(): GitSeenRepository | null {
    return Object.isNull(this.status.upstream) ? null : GitSeenRepository.withRemoteOf(this.status);
  }

  // Writes once the ask gives an answer; null is a cancelled ask.
  public async askAsync<T>(ask: (target: GitWriteTarget) => Promise<T | null>, write: (target: GitWriteTarget, answer: T) => Promise<unknown>): Promise<void> {
    const answer: T | null = await ask(this);
    if (!Object.isNull(answer))
      await write(this, answer);
  }
}
