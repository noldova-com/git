/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ConflictKind, FileState, GitStatus, StatusEntry, SubmoduleStatus } from "@noldova/git.protocol";

import { StatusPaths } from "../../src/models/status-paths.ts";

describe("StatusPaths", () => {
  const entry = (path: string, index: FileState, worktree: FileState, conflict: ConflictKind | null = null, submodule: SubmoduleStatus | null = null): StatusEntry =>
    new StatusEntry(path, undefined, null, undefined, index, worktree, conflict, submodule, null, null);
  const status = new GitStatus("main", null, null, [
    entry("a.txt", FileState.Unmodified, FileState.Modified),
    entry("src/b.ts", FileState.Modified, FileState.Unmodified),
    entry("src/app/c.ts", FileState.Modified, FileState.Modified),
    entry("src/new.ts", FileState.Untracked, FileState.Untracked),
    entry("src/both.ts", FileState.Unmodified, FileState.Unmodified, ConflictKind.BothModified),
    entry("src/lib", FileState.Unmodified, FileState.Modified, null, new SubmoduleStatus(true, false, false)),
    entry("srcs/d.ts", FileState.Unmodified, FileState.Modified),
    entry("old.txt", FileState.Ignored, FileState.Ignored)
  ], false, "f1", null, null);

  test("takes every change of its kind for all: changed in the worktree to stage, staged to unstage, and changed but no submodule to discard", () => {
    assert.deepEqual(StatusPaths.resolve(status, [], true, StatusPaths.isChanged), ["a.txt", "src/app/c.ts", "src/new.ts", "src/lib", "srcs/d.ts"]);
    assert.deepEqual(StatusPaths.resolve(status, [], true, StatusPaths.isStaged), ["src/b.ts", "src/app/c.ts"]);
    assert.deepEqual(StatusPaths.resolve(status, [], true, StatusPaths.isDiscardable), ["a.txt", "src/app/c.ts", "src/new.ts", "srcs/d.ts"]);
  });

  test("keeps a path the status lists as it is, conflicts and every kind included, and takes a folder's changes of its kind under it", () => {
    assert.deepEqual(StatusPaths.resolve(status, ["src/both.ts", "src/b.ts", "src"], false, StatusPaths.isChanged),
      ["src/both.ts", "src/b.ts", "src/app/c.ts", "src/new.ts", "src/lib"]);
    assert.deepEqual(StatusPaths.resolve(status, ["src/app/", "src\\app"], false, StatusPaths.isStaged), ["src/app/c.ts", "src/app/c.ts"]);
  });

  test("keeps a path the status doesn't list and no change falls under as it is, for git or the writer to judge", () => {
    assert.deepEqual(StatusPaths.resolve(status, ["missing.txt", "srcs/d.ts"], false, StatusPaths.isStaged), ["missing.txt", "srcs/d.ts"]);
    assert.deepEqual(StatusPaths.resolve(status, ["src"], false, () => false), ["src"]);
  });
});
