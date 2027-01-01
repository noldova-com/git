/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitStatus, StatusEntry } from "@noldova/git.protocol";

export class GitStatusCounts {
  // Gives each entry of an uncounted status the line counts the shown status had for the same file in the same states, so the counts don't blink out
  // while the counted read that replaces them runs.
  public static carried(next: GitStatus, shown: GitStatus | null): GitStatus {
    const counted = new Map<string, StatusEntry>();
    for (const entry of shown?.entries ?? [])
      if (!Object.isNull(entry.indexCounts) || !Object.isNull(entry.worktreeCounts))
        counted.set(GitStatusCounts.keyOf(entry), entry);
    if (counted.size === 0)
      return next;
    const entries = next.entries.map(t => {
      const before = counted.get(GitStatusCounts.keyOf(t));
      return Object.isUndefined(before) || before.index !== t.index || before.worktree !== t.worktree ? t
        : new StatusEntry(t.path, t.pathBytes, t.originalPath, t.originalPathBytes, t.index, t.worktree, t.conflict, t.submodule, before.indexCounts,
          before.worktreeCounts, undefined, t.indexExecutable, t.worktreeExecutable);
    });

    return new GitStatus(next.branch, next.head, next.upstream, entries, next.truncated, next.fingerprint, next.operation, next.remote, next.uncheckedLfsFiles,
      next.fetchedAt, false, undefined, next.repository);
  }

  // Tells apart entries whose paths read the same because they aren't UTF-8.
  private static keyOf(entry: StatusEntry): string {
    return JSON.stringify([entry.path, entry.pathBytes ?? null]);
  }
}
