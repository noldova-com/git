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
import { StatusEntries } from "../fixtures/status-entries.fixture.ts";

describe("StatusPaths", () => {
  const status = new GitStatus("main", null, null, [
    StatusEntries.of("a.txt", FileState.Unmodified, FileState.Modified),
    StatusEntries.of("src/b.ts", FileState.Modified, FileState.Unmodified),
    StatusEntries.of("src/app/c.ts", FileState.Modified, FileState.Modified),
    StatusEntries.of("src/new.ts", FileState.Untracked, FileState.Untracked),
    StatusEntries.of("src/both.ts", FileState.Unmodified, FileState.Unmodified, ConflictKind.BothModified),
    StatusEntries.of("src/lib", FileState.Unmodified, FileState.Modified, null, new SubmoduleStatus(true, false, false)),
    StatusEntries.of("srcs/d.ts", FileState.Unmodified, FileState.Modified),
    StatusEntries.of("old.txt", FileState.Ignored, FileState.Ignored)
  ], false, "f1", null, null);

  test("includes only a rename's source when unstaging its destination, keeping a copy's source staged", () => {
    const moved = new GitStatus("main", null, null, [
      new StatusEntry("docs/new", undefined, "old", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null),
      new StatusEntry("docs/copy", undefined, "source", undefined, FileState.Copied, FileState.Unmodified, null, null, null, null),
      StatusEntries.of("source", FileState.Modified, FileState.Unmodified)
    ], false, "f1", null, null);

    assert.deepEqual(StatusPaths.toUnstage(moved, ["docs"], false).map(t => t.text), ["docs/new", "docs/copy", "old"]);
    assert.deepEqual(StatusPaths.toUnstage(moved, ["docs/copy"], false).map(t => t.text), ["docs/copy"]);
    assert.deepEqual(StatusPaths.toUnstage(moved, ["docs/new", "old"], false).map(t => t.text), ["docs/new", "old"]);
  });

  test("names the path a staged rename came from, and none for another change or for a path that isn't UTF-8", () => {
    const moved = new GitStatus("main", null, null, [
      new StatusEntry("new", undefined, "old", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null),
      new StatusEntry("copy", undefined, "source", undefined, FileState.Copied, FileState.Unmodified, null, null, null, null),
      new StatusEntry("bytes", undefined, "a\uFFFDb", "Yf9i", FileState.Renamed, FileState.Unmodified, null, null, null, null)
    ], false, "f1", null, null);

    assert.deepEqual(["new", "copy", "bytes", "none"].map(t => StatusPaths.originalOf(moved, t)), ["old", null, null, null]);
  });

  test("keeps distinct rename sources with the same readable name", () => {
    const moved = new GitStatus("main", null, null, [
      new StatusEntry("first", undefined, "a�b", "Yf9i", FileState.Renamed, FileState.Unmodified, null, null, null, null),
      new StatusEntry("second", undefined, "a�b", "Yf5i", FileState.Renamed, FileState.Unmodified, null, null, null, null)
    ], false, "f1", null, null);

    assert.deepEqual(StatusPaths.toUnstage(moved, [], true).map(t => t.bytes), [undefined, undefined, "Yf9i", "Yf5i"]);
  });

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
