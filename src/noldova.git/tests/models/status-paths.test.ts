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

import { ChangeMissingException } from "../../src/exceptions/change-missing.exception.ts";
import { FolderTakenException } from "../../src/exceptions/folder-taken.exception.ts";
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
      new StatusEntry("bytes", undefined, "a\uFFFDb", "Yf9i", FileState.Renamed, FileState.Unmodified, null, null, null, null),
      new StatusEntry("c\uFFFDd", "Y/lk", "old", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null)
    ], false, "f1", null, null);

    assert.deepEqual(["new", "copy", "bytes", "c\uFFFDd", "none"].map(t => StatusPaths.originalOf(moved, t)), ["old", null, null, null, null]);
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

  test.each([["UTF-8", "g", undefined, "g/a", undefined], ["other", "g\ufffd", "Z/8=", "g\ufffd/a", "Z/8vYQ=="]])(
    "refuses a file with a %s name, or one in a folder of that name, only while the other one would stay in its place", (_, file, fileBytes, inside, insideBytes) => {
      const originalOf = (index: FileState): string | null => index === FileState.Renamed || index === FileState.Copied ? "source" : null;
      const statusOf = (...rows: readonly (readonly [FileState, FileState, ConflictKind?])[]): GitStatus => new GitStatus("main", null, null, [
        ...rows.map(([index, worktree, conflict], at) =>
          at === 0 ? new StatusEntry(file, fileBytes, originalOf(index), undefined, index, worktree, conflict ?? null, null, null, null)
            : new StatusEntry(inside, insideBytes, originalOf(index), undefined, index, worktree, conflict ?? null, null, null, null)),
        StatusEntries.of("gone", FileState.Deleted, FileState.Deleted), StatusEntries.of("gone.txt", FileState.Added, FileState.Modified)
      ], false, "f1", null, null);
      const refused = (error: unknown): boolean => error instanceof FolderTakenException && error.message.includes(` a folder named ${file}, `);
      const paths = [new GitPath(file, fileBytes), new GitPath(inside, insideBytes)];
      const toStage = (status: GitStatus, named: readonly GitPath[]): readonly GitPath[] => StatusPaths.toStage(status, named, false);
      const toUnstage = (status: GitStatus, named: readonly GitPath[]): readonly GitPath[] => StatusPaths.toUnstage(status, named, false);
      const { Added, Copied, Deleted, Renamed, Unmodified, Untracked } = FileState;
      // The row at the place given comes in, and the other one is in the index: taken out by the same write, or in the way.
      const cases = [
        [toStage, statusOf([Unmodified, Deleted], [Untracked, Untracked]), 1], [toStage, statusOf([Untracked, Untracked], [Unmodified, Deleted]), 0],
        [toUnstage, statusOf([Deleted, Unmodified], [Added, Unmodified]), 0], [toUnstage, statusOf([Added, Unmodified], [Deleted, Unmodified]), 1],
        [toUnstage, statusOf([Deleted, Unmodified], [Renamed, Unmodified]), 0], [toUnstage, statusOf([Copied, Unmodified], [Deleted, Unmodified]), 1],
        [toUnstage, statusOf([Deleted, Unmodified], [Unmodified, Added]), 0], [toUnstage, statusOf([Unmodified, Added], [Deleted, Unmodified]), 1]
      ] as const;
      for (const [take, status, at] of cases) {
        assert.throws(() => take(status, paths.slice(at, at + 1)), refused);
        assert.deepEqual(take(status, paths.slice(1 - at, 2 - at)).slice(0, 1), paths.slice(1 - at, 2 - at));
        assert.deepEqual(take(status, paths).slice(0, 2), paths);
        assert.deepEqual(take(status, [new GitPath("gone", undefined)]).map(t => t.text), ["gone"]);
      }

      const { BothAdded } = ConflictKind;
      for (const take of [toStage, toUnstage]) {
        assert.throws(() => take(statusOf([Untracked, Untracked], [Unmodified, Unmodified, BothAdded]), paths.slice(0, 1)), refused);
        assert.throws(() => take(statusOf([Unmodified, Unmodified, BothAdded], [Untracked, Untracked]), paths.slice(1)), refused);
      }
      // A change on the write's other side stays where it is, and is in nobody's way.
      assert.deepEqual(toUnstage(statusOf([Deleted, Unmodified], [Untracked, Untracked]), paths.slice(0, 1)), paths.slice(0, 1));
      assert.deepEqual(toStage(statusOf([Added, Unmodified], [Deleted, Unmodified]), paths.slice(0, 1)), paths.slice(0, 1));
    });

  test("unstages a rename only while nothing else staged is in its old file's place, and lets an unselected rename be", () => {
    const renamed = (from: string, to: string, other: string): GitStatus => new GitStatus("main", null, null, [
      new StatusEntry(to, undefined, from, undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null),
      StatusEntries.of(other, FileState.Added, FileState.Unmodified)
    ], false, "f1", null, null);

    for (const [from, to, other] of [["g/a", "b", "g"], ["g", "g/new", "g/other"]] as const) {
      const status = renamed(from, to, other);
      assert.throws(() => StatusPaths.toUnstage(status, [to], false), (error: unknown) => error instanceof FolderTakenException && error.message.includes(" a folder named g, "));
      assert.deepEqual(StatusPaths.toUnstage(status, [other], false).map(t => t.text), [other]);
      assert.deepEqual(StatusPaths.toUnstage(status, [], true).map(t => t.text), [to, other, from]);
    }
  });

  test("stages a rename git sees in the worktree with its old file, whose place another file may then take, and refuses that file alone", () => {
    const moved = new GitStatus("main", null, null, [
      new StatusEntry("b", undefined, "g/a", undefined, FileState.Unmodified, FileState.Renamed, null, null, null, null),
      StatusEntries.of("g", FileState.Untracked, FileState.Untracked)
    ], false, "f1", null, null);

    assert.deepEqual(StatusPaths.toStage(moved, ["b"], false).map(t => t.text), ["b", "g/a"]);
    assert.deepEqual(StatusPaths.toStage(moved, [], true).map(t => t.text), ["b", "g", "g/a"]);
    assert.deepEqual([...StatusPaths.deletedIn(moved)], ["g/a"]);
    assert.throws(() => StatusPaths.toStage(moved, ["g"], false), (error: unknown) => error instanceof FolderTakenException);
  });

  test("takes every change of its kind for the repository's own folder", () => {
    for (const own of [".", "./"]) {
      assert.deepEqual(StatusPaths.toStage(status, [own], false).map(t => t.text), ["a.txt", "src/app/c.ts", "src/new.ts", "src/lib", "srcs/d.ts"]);
      assert.deepEqual(StatusPaths.toUnstage(status, [own], false).map(t => t.text), ["src/b.ts", "src/app/c.ts"]);
    }
  });

  test("takes a path for a change on the write's side or an entry the index holds, a rename's old file on the rename's side alone, and refuses any other by its bytes", () => {
    const { Added, Deleted, Modified, Renamed, Unmodified, Untracked } = FileState;
    const odd = "old\ufffd";
    const listed = new GitStatus("main", null, null, [
      new StatusEntry("new", undefined, odd, "b2xk/w==", Renamed, Unmodified, null, null, null, null),
      new StatusEntry("moved", undefined, "from", undefined, Unmodified, Renamed, null, null, null, null),
      StatusEntries.of("changed", Unmodified, Modified), StatusEntries.of("staged", Modified, Unmodified), StatusEntries.of("marked", Unmodified, Added),
      StatusEntries.of("both", Unmodified, Unmodified, ConflictKind.BothModified), StatusEntries.of("lost", Deleted, Unmodified),
      StatusEntries.of("again", Deleted, Unmodified), StatusEntries.of("again", Untracked, Untracked), StatusEntries.of("fresh", Untracked, Untracked)
    ], false, "f1", null, null);
    const all = [
      ...["new", "moved", "from", "changed", "staged", "marked", "both", "lost", "again", "fresh", "none", odd].map(t => new GitPath(t, undefined)), new GitPath(odd, "b2xk/w==")
    ];
    const refusedBy = (requireOf: (status: GitStatus, paths: readonly GitPath[]) => void): readonly GitPath[] => all.filter(t => {
      try {
        requireOf(listed, [new GitPath("new", undefined), t]);
        return false;
      } catch (error) {
        assert.ok(error instanceof ChangeMissingException && error.message.includes(` nothing at ${t.text} that`));
        return true;
      }
    });

    assert.deepEqual(refusedBy((status, paths) => StatusPaths.requireStageable(status, paths)).map(t => [t.text, t.bytes]),
      [["lost", undefined], ["none", undefined], [odd, undefined], [odd, "b2xk/w=="]]);
    assert.deepEqual(refusedBy((status, paths) => StatusPaths.requireUnstageable(status, paths)).map(t => [t.text, t.bytes]),
      [["from", undefined], ["fresh", undefined], ["none", undefined], [odd, undefined]]);
  });

  test("tells the files gone from the worktree by their bytes, and none that is only staged as deleted", () => {
    const gone = new GitStatus("main", null, null, [
      new StatusEntry("d\ufffd", "ZP8=", null, undefined, FileState.Unmodified, FileState.Deleted, null, null, null, null),
      StatusEntries.of("staged", FileState.Deleted, FileState.Unmodified)
    ], false, "f1", null, null);

    assert.deepEqual([...StatusPaths.deletedIn(gone)], ["d\xff"]);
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
      for (const gone of [new GitPath("dir/b\ufffd", undefined), new GitPath("a\ufffd", "Yf4="), new GitPath("dir", undefined), new GitPath("a\ufffd", "ZGlyL2L/"), new GitPath("again", "Yf8=")])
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

    test("refuses a rename's old name in text that another old name or a listed file is shown as, on the rename's side, and takes each by its bytes", () => {
      const renamedOn = (index: FileState, worktree: FileState, current: StatusEntry): GitStatus => new GitStatus("main", null, null, [
        ...([["b", "a\ufffd", "Yf8="], ["c", "a\ufffd", undefined], ["d", "e\ufffd", "Zf8="], ["f", "h\ufffd", "aP8="]] as const)
          .map(([path, old, bytes]) => new StatusEntry(path, undefined, old, bytes, index, worktree, null, null, null, null)),
        current
      ], false, "f1", null, null);
      const toStage = (status: GitStatus, paths: readonly (string | GitPath)[]): readonly GitPath[] => StatusPaths.toStage(status, paths, false);
      const toUnstage = (status: GitStatus, paths: readonly (string | GitPath)[]): readonly GitPath[] => StatusPaths.toUnstage(status, paths, false);
      const cases = [
        [renamedOn(FileState.Renamed, FileState.Unmodified, odd("e\ufffd", undefined, FileState.Added, FileState.Unmodified)), toUnstage, toStage],
        [renamedOn(FileState.Unmodified, FileState.Renamed, odd("e\ufffd", undefined, FileState.Untracked, FileState.Untracked)), toStage, toUnstage]
      ] as const;

      for (const [status, own, other] of cases) {
        for (const shared of ["a\ufffd", "./a\ufffd", "e\ufffd"])
          assert.throws(() => own(status, [shared]), (error: unknown) => error instanceof NameSharedException && error.message === new NameSharedException(shared, true).message, shared);
        assert.deepEqual(own(status, ["h\ufffd"]), [new GitPath("h\ufffd", "aP8=")]);
        for (const path of [new GitPath("a\ufffd", "Yf8="), new GitPath("a\ufffd", undefined), new GitPath("e\ufffd", "Zf8="), new GitPath("e\ufffd", undefined)])
          assert.deepEqual(own(status, [path]), [path]);
        assert.deepEqual(other(status, ["e\ufffd"]), [new GitPath("e\ufffd", undefined)]);
      }
    });

    test("refuses every text with the character for invalid bytes while the status is cut, since a file beyond the cut may be shown the same, and takes the bytes and other texts", () => {
      for (const [file, folder] of [["Yf8=", "Yv8vYw=="], [undefined, undefined]] as const) {
        const cut = new GitStatus("main", null, null, [
          odd("a\ufffd", file, FileState.Modified, FileState.Modified), odd("b\ufffd/c", folder, FileState.Modified, FileState.Modified),
          odd("d", undefined, FileState.Modified, FileState.Modified)
        ], true, "f1", null, null);

        for (const take of [(paths: readonly (string | GitPath)[]) => StatusPaths.toStage(cut, paths, false), (paths: readonly (string | GitPath)[]) => StatusPaths.toUnstage(cut, paths, false)]) {
          for (const unsure of ["a\ufffd", "./a\ufffd", "b\ufffd", "b\ufffd/c", "gone\ufffd"])
            assert.throws(() => take([unsure]), (error: unknown) => error instanceof NameSharedException && error.message === new NameSharedException(unsure, false).message, unsure);
          assert.deepEqual(take([new GitPath("a\ufffd", file), "d"]), [new GitPath("a\ufffd", file), new GitPath("d", undefined)]);
        }
      }
    });

    test("unstages a rename's destination by its bytes with its source, also beside a file that has the name the source is shown with", () => {
      const moved = new GitStatus("main", null, null, [
        new StatusEntry("n\ufffd", "bv8=", "o\ufffd", "b/8=", FileState.Renamed, FileState.Unmodified, null, null, null, null),
        new StatusEntry("m", undefined, "n\ufffd", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null),
        odd("o\ufffd", undefined, FileState.Added, FileState.Unmodified)
      ], false, "f1", null, null);

      assert.deepEqual(StatusPaths.toUnstage(moved, [new GitPath("n\ufffd", "bv8=")], false).map(t => t.bytes), ["bv8=", "b/8="]);
      assert.deepEqual(StatusPaths.toUnstage(moved, [], true).map(t => [t.text, t.bytes]), [["n\ufffd", "bv8="], ["m", undefined], ["o\ufffd", undefined], ["o\ufffd", "b/8="], ["n\ufffd", undefined]]);
    });
  });
});
