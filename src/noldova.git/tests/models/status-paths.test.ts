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

import { NameSharedException } from "../../src/exceptions/name-shared.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import { GitPath } from "../../src/models/git-path.ts";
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

  const textsOf = (...call: Parameters<typeof StatusPaths.resolve>): readonly string[] => StatusPaths.resolve(...call).map(t => t.text);

  test("takes every change of its kind for all: changed in the worktree to stage, staged to unstage, and changed but no submodule to discard", () => {
    assert.deepEqual(textsOf(status, [], true, StatusPaths.isChanged), ["a.txt", "src/app/c.ts", "src/new.ts", "src/lib", "srcs/d.ts"]);
    assert.deepEqual(textsOf(status, [], true, StatusPaths.isStaged), ["src/b.ts", "src/app/c.ts"]);
    assert.deepEqual(textsOf(status, [], true, StatusPaths.isDiscardable), ["a.txt", "src/app/c.ts", "src/new.ts", "srcs/d.ts"]);
  });

  test("keeps a path the status lists as it is, conflicts and every kind included, and takes a folder's changes of its kind under it", () => {
    assert.deepEqual(textsOf(status, ["src/both.ts", "src/b.ts", "src"], false, StatusPaths.isChanged),
      ["src/both.ts", "src/b.ts", "src/app/c.ts", "src/new.ts", "src/lib"]);
    assert.deepEqual(textsOf(status, ["src/app/", "src\\app"], false, StatusPaths.isStaged), ["src/app/c.ts", "src/app/c.ts"]);
  });

  test("keeps a path the status doesn't list and no change falls under as it is, for git or the writer to judge", () => {
    assert.deepEqual(textsOf(status, ["missing.txt", "srcs/d.ts"], false, StatusPaths.isStaged), ["missing.txt", "srcs/d.ts"]);
    assert.deepEqual(textsOf(status, ["src"], false, () => false), ["src"]);
  });

  describe("with paths that aren't UTF-8", () => {
    const odd = (path: string, bytes: string | undefined, index: FileState, worktree: FileState): StatusEntry =>
      new StatusEntry(path, bytes, null, undefined, index, worktree, null, null, null, null);
    const strange = new GitStatus("main", null, null, [
      odd("a\ufffd", "Yf8=", FileState.Modified, FileState.Modified), odd("a\ufffd", undefined, FileState.Untracked, FileState.Untracked),
      odd("dir/b\ufffd", "ZGlyL2L/", FileState.Modified, FileState.Modified), odd("dir/b\ufffd", "ZGlyL2L+", FileState.Modified, FileState.Modified),
      odd("dir/c\ufffd", "ZGlyL2P/", FileState.Modified, FileState.Modified),
      odd("again", undefined, FileState.Deleted, FileState.Unmodified), odd("again", undefined, FileState.Untracked, FileState.Untracked)
    ], false, "f1", null, null);
    const bytesOf = (paths: readonly (string | GitPath)[], all: boolean): unknown => StatusPaths.resolve(strange, paths, all, StatusPaths.isChanged).map(t => [t.text, t.bytes]);

    test("names each by its own bytes, on its own, in a folder and in all", () => {
      const folder = [["dir/b\ufffd", "ZGlyL2L/"], ["dir/b\ufffd", "ZGlyL2L+"], ["dir/c\ufffd", "ZGlyL2P/"]];

      assert.deepEqual(bytesOf(["dir/c\ufffd"], false), [["dir/c\ufffd", "ZGlyL2P/"]]);
      assert.deepEqual(bytesOf(["dir"], false), folder);
      assert.deepEqual(bytesOf([], true), [["a\ufffd", "Yf8="], ["a\ufffd", undefined], ...folder, ["again", undefined]]);
      assert.deepEqual(StatusPaths.toUnstage(strange, ["dir"], false).map(t => t.bytes), ["ZGlyL2L/", "ZGlyL2L+", "ZGlyL2P/"]);
    });

    test("refuses a text that two files share, and takes a path listed twice for the same file", () => {
      for (const shared of ["a\ufffd", "dir/b\ufffd"])
        assert.throws(() => bytesOf(["dir/c\ufffd", shared], false), (error: unknown) => error instanceof NameSharedException && error.message.includes(shared));
      assert.deepEqual(bytesOf(["again"], false), [["again", undefined]]);
    });

    test("takes exactly the files named by their bytes, also ones that share a text, and refuses as moved one the status doesn't list", () => {
      const named = [new GitPath("dir/b\ufffd", "ZGlyL2L/"), new GitPath("dir/b\ufffd", "ZGlyL2L+"), new GitPath("a\ufffd", undefined)];

      assert.deepEqual(bytesOf(named, false), named.map(t => [t.text, t.bytes]));
      for (const gone of [new GitPath("dir/b\ufffd", undefined), new GitPath("a\ufffd", "Yf4="), new GitPath("dir", undefined)])
        assert.throws(() => bytesOf([gone], false), (error: unknown) => error instanceof StatusMovedException);
    });

    const folders = new GitStatus("main", null, null, [
      odd("d\ufffd/a", "ZP8vYQ==", FileState.Modified, FileState.Modified), odd("d\ufffd/b", "ZP4vYg==", FileState.Modified, FileState.Modified),
      odd("e\ufffd/a", "Zf8vYQ==", FileState.Modified, FileState.Modified), odd("e\ufffd/b", "Zf8vYg==", FileState.Modified, FileState.Modified),
      odd("f\ufffd", "Zv8=", FileState.Modified, FileState.Modified), odd("f\ufffd/a", undefined, FileState.Added, FileState.Modified),
      odd("g\ufffd", "Z/8=", FileState.Deleted, FileState.Deleted), odd("g\ufffd/a", "Z/8vYQ==", FileState.Untracked, FileState.Untracked),
      odd("top/h\ufffd/a", "dG9wL2j/L2E=", FileState.Modified, FileState.Modified), odd("top/h\ufffd/b", "dG9wL2j+L2I=", FileState.Modified, FileState.Modified)
    ], false, "f1", null, null);
    const takenOf = (path: string): readonly string[] => StatusPaths.resolve(folders, [path], false, StatusPaths.isChanged).map(t => GitPath.toBytes(t.text, t.bytes).toString("latin1"));

    test("refuses a folder's text that two folders, or a folder and a file, share, however it is spelled, and takes one that names a single folder", () => {
      for (const shared of ["d\ufffd", "./d\ufffd/", "f\ufffd", "f\ufffd//", "top/h\ufffd", "top//h\ufffd", "top\\h\ufffd"])
        for (const belongs of [StatusPaths.isChanged, StatusPaths.isStaged])
          assert.throws(() => StatusPaths.resolve(folders, [shared], false, belongs), (error: unknown) => error instanceof NameSharedException && error.message.includes(shared), shared);
      assert.deepEqual([takenOf("e\ufffd"), takenOf("g\ufffd"), takenOf("top")], [["e\xff/a", "e\xff/b"], ["g\xff"], ["top/h\xff/a", "top/h\xfe/b"]]);
    });

    test("finds a file however its path is spelled, with its bytes, and refuses a shared text in every spelling", () => {
      for (const path of ["./dir/c\ufffd", "dir/./c\ufffd", "dir//c\ufffd", "dir\\c\ufffd", "dir/c\ufffd/"])
        assert.deepEqual(bytesOf([path], false), [["dir/c\ufffd", "ZGlyL2P/"]], path);
      for (const path of ["./a\ufffd", "a\ufffd/", "./dir/b\ufffd", "dir/./b\ufffd", "dir//b\ufffd", "dir\\b\ufffd"])
        assert.throws(() => bytesOf([path], false), (error: unknown) => error instanceof NameSharedException, path);
    });

    test("unstages a rename's destination by its bytes with its source, also beside a file that has the name the source is shown with", () => {
      const moved = new GitStatus("main", null, null, [
        new StatusEntry("n\ufffd", "bv8=", "o\ufffd", "b/8=", FileState.Renamed, FileState.Unmodified, null, null, null, null),
        new StatusEntry("m", undefined, "n\ufffd", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null),
        odd("o\ufffd", undefined, FileState.Added, FileState.Unmodified)
      ], false, "f1", null, null);

      assert.deepEqual(StatusPaths.toUnstage(moved, ["n\ufffd"], false).map(t => t.bytes), ["bv8=", "b/8="]);
      assert.deepEqual(StatusPaths.toUnstage(moved, [], true).map(t => [t.text, t.bytes]), [["n\ufffd", "bv8="], ["m", undefined], ["o\ufffd", undefined], ["o\ufffd", "b/8="], ["n\ufffd", undefined]]);
    });
  });
});
