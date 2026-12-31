/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { ConflictKind, FileState, type GitStatus, LineCounts, StatusEntry, SubmoduleStatus } from "@noldova/git.protocol";

import { GitStatusMoves } from "../../../src/app/models/git-status-moves.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitStatusMoves", () => {
  const counts: LineCounts = new LineCounts(4, 2);
  const entry = (path: string, index: FileState, worktree: FileState): StatusEntry => GitFixtures.entry(path, index, worktree, counts);
  const statesOf = (status: GitStatus): readonly unknown[] =>
    status.entries.map(t => [t.path, t.index, t.worktree, t.indexCounts?.toJson() ?? null, t.worktreeCounts?.toJson() ?? null]);
  const fixed: readonly StatusEntry[] = [
    GitFixtures.entry("conflict.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    new StatusEntry("module", undefined, null, undefined, FileState.Modified, FileState.Modified, null, new SubmoduleStatus(true, false, false), null, null),
    new StatusEntry("new-name.ts", undefined, "old-name.ts", undefined, FileState.Renamed, FileState.Modified, null, null, null, null)
  ];
  const fixedStates: readonly unknown[] = statesOf(GitFixtures.status(fixed));

  it("stages each picked change into the index, and leaves the rest, those whose move git decides alone included, as they are", () => {
    const status: GitStatus = GitFixtures.status([
      entry("new.ts", FileState.Untracked, FileState.Untracked),
      entry("changed.ts", FileState.Unmodified, FileState.Modified),
      entry("typed.ts", FileState.Unmodified, FileState.TypeChanged),
      entry("both.ts", FileState.Added, FileState.Modified),
      entry("removed.ts", FileState.Unmodified, FileState.Deleted),
      entry("added-gone.ts", FileState.Added, FileState.Deleted),
      entry("staged.ts", FileState.Modified, FileState.Unmodified),
      entry("ignored.ts", FileState.Ignored, FileState.Ignored),
      entry("other.ts", FileState.Unmodified, FileState.Modified),
      ...fixed
    ], null, { fingerprint: "f7", branch: "work" });

    const staged: GitStatus = GitStatusMoves.staged(status, ["new.ts", "changed.ts", "typed.ts", "both.ts", "removed.ts", "added-gone.ts", "staged.ts", "ignored.ts",
      ...fixed.map(t => t.path)]);

    expect(statesOf(staged)).toEqual([
      ["new.ts", FileState.Added, FileState.Unmodified, { added: 4, removed: 2 }, null],
      ["changed.ts", FileState.Modified, FileState.Unmodified, { added: 4, removed: 2 }, null],
      ["typed.ts", FileState.TypeChanged, FileState.Unmodified, { added: 4, removed: 2 }, null],
      ["both.ts", FileState.Added, FileState.Unmodified, null, null],
      ["removed.ts", FileState.Deleted, FileState.Unmodified, null, null],
      ["staged.ts", FileState.Modified, FileState.Unmodified, { added: 4, removed: 2 }, null],
      ["ignored.ts", FileState.Ignored, FileState.Ignored, { added: 4, removed: 2 }, { added: 4, removed: 2 }],
      ["other.ts", FileState.Unmodified, FileState.Modified, null, { added: 4, removed: 2 }],
      ...fixedStates
    ]);
    expect([staged.fingerprint, staged.branch]).toEqual(["f7", "work"]);
  });

  it("moves exactly the files picked by their bytes, though others read the same", () => {
    const odd = (bytes: string | undefined, index: FileState, worktree: FileState): StatusEntry =>
      new StatusEntry("a\ufffd", bytes, null, undefined, index, worktree, null, null, null, null);
    const status = (index: FileState, worktree: FileState): GitStatus => GitFixtures.status([odd("Yf8=", index, worktree), odd("Yf4=", index, worktree), odd(undefined, index, worktree)]);
    const movedOf = (moved: GitStatus, state: FileState): readonly unknown[] => moved.entries.filter(t => t.index === state).map(t => t.pathBytes ?? "");
    const pick = [["a\ufffd", "a\ufffd"], ["Yf4=", ""]] as const;

    expect(movedOf(GitStatusMoves.staged(status(FileState.Unmodified, FileState.Modified), ...pick), FileState.Modified)).toEqual(["Yf4=", ""]);
    expect(movedOf(GitStatusMoves.unstaged(status(FileState.Modified, FileState.Unmodified), ...pick), FileState.Unmodified)).toEqual(["Yf4=", ""]);
  });

  it("moves how a file's executable bit changed with the change", () => {
    const run = (index: FileState, worktree: FileState): GitStatus => GitFixtures.status([new StatusEntry("run.sh", undefined, null, undefined, index, worktree, null, null,
      counts, counts, undefined, index === FileState.Modified ? true : null, worktree === FileState.Modified ? true : null)]);
    const bitsOf = (status: GitStatus): readonly unknown[] => status.entries.map(t => [t.indexExecutable, t.worktreeExecutable]);

    expect(bitsOf(GitStatusMoves.staged(run(FileState.Unmodified, FileState.Modified), ["run.sh"]))).toEqual([[true, null]]);
    expect(bitsOf(GitStatusMoves.unstaged(run(FileState.Modified, FileState.Unmodified), ["run.sh"]))).toEqual([[null, true]]);
    expect(bitsOf(GitStatusMoves.staged(run(FileState.Modified, FileState.Modified), ["run.sh"]))).toEqual([[null, null]]);
  });

  it("unstages each picked change back to the worktree, and leaves the rest as they are", () => {
    const status: GitStatus = GitFixtures.status([
      entry("added.ts", FileState.Added, FileState.Unmodified),
      entry("added-changed.ts", FileState.Added, FileState.Modified),
      entry("added-gone.ts", FileState.Added, FileState.Deleted),
      entry("staged.ts", FileState.Modified, FileState.Unmodified),
      entry("both.ts", FileState.Modified, FileState.Modified),
      entry("deleted.ts", FileState.Deleted, FileState.Unmodified),
      entry("changed.ts", FileState.Unmodified, FileState.Modified),
      entry("new.ts", FileState.Untracked, FileState.Untracked),
      entry("ignored.ts", FileState.Ignored, FileState.Ignored),
      entry("other.ts", FileState.Modified, FileState.Unmodified),
      ...fixed
    ]);

    const unstaged: GitStatus = GitStatusMoves.unstaged(status, ["added.ts", "added-changed.ts", "added-gone.ts", "staged.ts", "both.ts", "deleted.ts", "changed.ts", "new.ts",
      "ignored.ts", ...fixed.map(t => t.path)]);

    expect(statesOf(unstaged)).toEqual([
      ["added.ts", FileState.Untracked, FileState.Untracked, null, null],
      ["added-changed.ts", FileState.Untracked, FileState.Untracked, null, null],
      ["staged.ts", FileState.Unmodified, FileState.Modified, null, { added: 4, removed: 2 }],
      ["both.ts", FileState.Unmodified, FileState.Modified, null, null],
      ["deleted.ts", FileState.Unmodified, FileState.Deleted, null, { added: 4, removed: 2 }],
      ["changed.ts", FileState.Unmodified, FileState.Modified, null, { added: 4, removed: 2 }],
      ["new.ts", FileState.Untracked, FileState.Untracked, null, { added: 4, removed: 2 }],
      ["ignored.ts", FileState.Ignored, FileState.Ignored, { added: 4, removed: 2 }, { added: 4, removed: 2 }],
      ["other.ts", FileState.Modified, FileState.Unmodified, { added: 4, removed: 2 }, null],
      ...fixedStates
    ]);
  });

  it("picks every change under a picked folder, at any depth, and none in a folder that only starts with its name", () => {
    const status: GitStatus = GitFixtures.status([
      entry("src/a.ts", FileState.Unmodified, FileState.Modified),
      entry("src/deep/b.ts", FileState.Unmodified, FileState.Modified),
      entry("src-old/c.ts", FileState.Unmodified, FileState.Modified),
      entry("src", FileState.Unmodified, FileState.Modified)
    ]);

    expect(GitStatusMoves.staged(status, ["src"]).entries.map(t => [t.path, t.index])).toEqual([
      ["src/a.ts", FileState.Modified], ["src/deep/b.ts", FileState.Modified], ["src-old/c.ts", FileState.Unmodified], ["src", FileState.Modified]
    ]);
  });
});
