/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, GitStatus, type LineCounts, StatusEntry } from "@noldova/git.protocol";

// What the status will be once the paths, files or folders, are staged or unstaged, so the view moves their rows at once while the write runs; the refresh
// after the write shows what git did. An entry whose move git decides alone, a conflict, a submodule or a rename, stays as it is until then.
export class GitStatusMoves {
  public static staged(status: GitStatus, paths: readonly string[], pathBytes: readonly string[] | null = null): GitStatus {
    return GitStatusMoves.moved(status, paths, pathBytes, GitStatusMoves.stagedEntry);
  }

  public static unstaged(status: GitStatus, paths: readonly string[], pathBytes: readonly string[] | null = null): GitStatus {
    return GitStatusMoves.moved(status, paths, pathBytes, GitStatusMoves.unstagedEntry);
  }

  private static moved(status: GitStatus, paths: readonly string[], pathBytes: readonly string[] | null, move: (entry: StatusEntry) => StatusEntry | null): GitStatus {
    const picked: ReadonlySet<string> = new Set<string>(Object.isNull(pathBytes) ? paths : paths.map((path, index) => GitStatusMoves.keyOf(path, pathBytes[index])));
    const entries: StatusEntry[] = [];
    for (const entry of status.entries) {
      const isPicked = Object.isNull(pathBytes) ? GitStatusMoves.isPicked(entry.path, picked) : picked.has(GitStatusMoves.keyOf(entry.path, entry.pathBytes ?? ""));
      const isMovable = Object.isNull(entry.conflict) && Object.isNull(entry.submodule) && Object.isNull(entry.originalPath);
      const next: StatusEntry | null = isPicked && isMovable ? move(entry) : entry;
      if (!Object.isNull(next))
        entries.push(next);
    }

    return new GitStatus(status.branch, status.head, status.upstream, entries, status.truncated, status.fingerprint, status.operation, status.remote,
      status.uncheckedLfsFiles, status.fetchedAt, false, undefined, status.repository);
  }

  // Tells apart files whose paths read the same because they aren't UTF-8.
  private static keyOf(path: string, bytes: string | undefined): string {
    return JSON.stringify([path, bytes]);
  }

  // Whether the path, or a folder it is in, is picked; a lookup per folder, so staging every path of a large status stays linear.
  private static isPicked(path: string, picked: ReadonlySet<string>): boolean {
    for (let end = path.length; end > 0; end = path.lastIndexOf("/", end - 1))
      if (picked.has(path.slice(0, end)))
        return true;
    return false;
  }

  // Staging takes the worktree's change into the index: a new file is added, a deleted one deleted, and an added file deleted again leaves no entry.
  private static stagedEntry(entry: StatusEntry): StatusEntry | null {
    const { index, worktree } = entry;
    if (worktree === FileState.Unmodified || worktree === FileState.Ignored)
      return entry;
    if (worktree === FileState.Untracked)
      return GitStatusMoves.with(entry, FileState.Added, FileState.Unmodified, entry.worktreeCounts, null);
    if (worktree === FileState.Deleted)
      return index === FileState.Added ? null : GitStatusMoves.with(entry, FileState.Deleted, FileState.Unmodified, null, null);
    return index === FileState.Unmodified
      ? GitStatusMoves.with(entry, worktree, FileState.Unmodified, entry.worktreeCounts, null, entry.worktreeExecutable)
      : GitStatusMoves.with(entry, index, FileState.Unmodified, null, null);
  }

  // Unstaging takes the index's change back to the worktree: an added file turns untracked, or leaves no entry when it is gone from the disk too.
  private static unstagedEntry(entry: StatusEntry): StatusEntry | null {
    const { index, worktree } = entry;
    if (index === FileState.Unmodified || index === FileState.Untracked || index === FileState.Ignored)
      return entry;
    if (index === FileState.Added)
      return worktree === FileState.Deleted ? null : GitStatusMoves.with(entry, FileState.Untracked, FileState.Untracked, null, null);
    return worktree === FileState.Unmodified
      ? GitStatusMoves.with(entry, FileState.Unmodified, index, null, entry.indexCounts, null, entry.indexExecutable)
      : GitStatusMoves.with(entry, FileState.Unmodified, worktree, null, null);
  }

  private static with(entry: StatusEntry, index: FileState, worktree: FileState, indexCounts: LineCounts | null, worktreeCounts: LineCounts | null,
    indexExecutable: boolean | null = null, worktreeExecutable: boolean | null = null): StatusEntry {
    return new StatusEntry(entry.path, entry.pathBytes, null, undefined, index, worktree, null, null, indexCounts, worktreeCounts, undefined, indexExecutable,
      worktreeExecutable);
  }
}
