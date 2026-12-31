/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, lstat, open, rm, symlink } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, onTestFinished, test, vi } from "vitest";

import { FailureCode, FileState, GitCode, StatusEntry, UntrustedSource } from "@noldova/git.protocol";

import { ContentMissingException } from "../../src/exceptions/content-missing.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { LineCountsReader } from "../../src/services/line-counts.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("LineCountsReader", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let reader: LineCountsReader;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ScriptedRunnerFixture(supervisor.context);
    reader = new LineCountsReader(runner, AppDatabases.none);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const entry = (file: string, index: FileState, worktree: FileState, pathBytes?: string): StatusEntry =>
    new StatusEntry(file, pathBytes, null, undefined, index, worktree, null, null, null, null);
  const folders = (): RepositoryFolders => new RepositoryFolders(repository.folder, repository.gitFolder, repository.gitFolder);
  const counts = (entries: readonly StatusEntry[]): unknown[] => entries.map(t => [t.indexCounts?.toJson() ?? null, t.worktreeCounts?.toJson() ?? null]);
  const unreadable = { name: "UnreadableOutputException", code: FailureCode.Git, gitCode: GitCode.UnreadableOutput, message: "git diff --numstat printed line counts that the module can't read." };

  test("reads numstat's counts, a binary file's as none, and a staged rename under its new path", async () => {
    await repository.writeAsync("old.txt", "old\n");
    await repository.writeAsync("bin.dat", Buffer.from([0, 1, 2]));
    await repository.runGitAsync(["add", "old.txt", "bin.dat"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "More"]);
    await repository.writeAsync("a.txt", "b\nc\n");
    await repository.writeAsync("bin.dat", Buffer.from([0, 3, 4]));
    await repository.runGitAsync(["mv", "old.txt", "new.txt"]);

    const entries = await reader.countAsync(folders(), [
      entry("a.txt", FileState.Unmodified, FileState.Modified),
      entry("bin.dat", FileState.Unmodified, FileState.Modified),
      new StatusEntry("new.txt", undefined, "old.txt", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null)
    ], []);

    assert.deepEqual(counts(entries), [[null, { added: 2, removed: 1 }], [null, null], [{ added: 0, removed: 0 }, null]]);
  });

  describe("line endings and the byte order mark", () => {
    const mark = "\ufeff";
    const files: readonly (readonly [string, string | Buffer, string | Buffer, unknown])[] = [
      ["to-crlf.txt", "a\nb\n", "a\r\nb\r\n", { added: 0, removed: 0, lineEnds: true }],
      ["to-lf.txt", "a\r\nb\r\n", "a\nb\n", { added: 0, removed: 0, lineEnds: true }],
      ["mixed.txt", "a\r\nb\nc\n", "a\nb\r\nc\n", { added: 0, removed: 0, lineEnds: true }],
      ["besides.txt", "a\nb\nc\n", "a\r\nB\r\nc\r\nd\r\n", { added: 2, removed: 1, lineEnds: true }],
      ["one-line.txt", "a\nb\nc\n", "a\r\nB\r\nc\r\n", { added: 1, removed: 1, lineEnds: true }],
      ["mark.txt", "a\nb\n", `${mark}a\nb\n`, { added: 0, removed: 0, byteOrderMark: true }],
      ["no-mark.txt", `${mark}a\nb\n`, "a\nb\n", { added: 0, removed: 0, byteOrderMark: true }],
      ["both.txt", "a\nb\n", `${mark}a\r\nb\r\n`, { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["mark-besides.txt", "a\nb\n", `${mark}A\nb\n`, { added: 1, removed: 1 }],
      ["one-mark-crlf.txt", "a\n", `${mark}a\r\n`, { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["one-mark-lf.txt", "a\r\n", `${mark}a\n`, { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["one-no-mark-crlf.txt", `${mark}a\n`, "a\r\n", { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["one-no-mark-lf.txt", `${mark}a\r\n`, "a\n", { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["first-crlf.txt", "a\nb\nc\n", `${mark}a\r\nb\nc\n`, { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["first-lf.txt", `${mark}a\r\nb\nc\n`, "a\nb\nc\n", { added: 0, removed: 0, lineEnds: true, byteOrderMark: true }],
      ["mark-crlf-kept.txt", "a\r\nb\r\n", `${mark}a\r\nb\r\n`, { added: 0, removed: 0, byteOrderMark: true }],
      ["unended.txt", "a", `${mark}a`, { added: 0, removed: 0, byteOrderMark: true }],
      ["unended-return.txt", "a\r", `${mark}a`, { added: 1, removed: 1 }],
      ["unended-returned.txt", "a", `${mark}a\r`, { added: 1, removed: 1 }],
      ["return-more.txt", "a\r\n", "a\r\r\n", { added: 1, removed: 1 }],
      ["return-more-mark.txt", "a\r\n", `${mark}a\r\r\n`, { added: 1, removed: 1 }],
      ["return-less-mark.txt", "a\r\r\n", `${mark}a\r\n`, { added: 1, removed: 1 }],
      ["return-more-no-mark.txt", `${mark}a\r\n`, "a\r\r\n", { added: 1, removed: 1 }],
      ["return-less-no-mark.txt", `${mark}a\r\r\n`, "a\r\n", { added: 1, removed: 1 }],
      ["returns-kept-mark.txt", "a\r\r\n", `${mark}a\r\r\n`, { added: 0, removed: 0, byteOrderMark: true }],
      ["empty-mark.txt", "", mark, { added: 0, removed: 0, byteOrderMark: true }],
      ["empty-no-mark.txt", mark, "", { added: 0, removed: 0, byteOrderMark: true }],
      ["empty-more.txt", "", `${mark}a`, { added: 1, removed: 0 }],
      ["encoded.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]), `${mark}caf\ufffd\n`, { added: 1, removed: 1 }],
      ["encoded-kept.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]), Buffer.from([0xef, 0xbb, 0xbf, 0x63, 0x61, 0x66, 0xe9, 0x0a]), { added: 0, removed: 0, byteOrderMark: true }],
      ["real.txt", "a\nb\n", "a\nB\n", { added: 1, removed: 1 }],
      ["more.txt", "a\n", "a\nb\n", { added: 1, removed: 0 }]
    ];

    test("counts no line that differs only in its line ending, nor a byte order mark's when it's all that changed, and says so, in the worktree and in the index", async () => {
      await repository.runGitAsync(["config", "core.autocrlf", "false"]);
      for (const [file, before] of files)
        await repository.writeAsync(file, before);
      await repository.runGitAsync(["add", "."]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Before"]);
      for (const [file, , after] of files)
        await repository.writeAsync(file, after);
      const changed = await reader.countAsync(folders(), files.map(t => entry(t[0], FileState.Unmodified, FileState.Modified)), []);
      await repository.runGitAsync(["add", "."]);
      const staged = await reader.countAsync(folders(), files.map(t => entry(t[0], FileState.Modified, FileState.Unmodified)), []);

      assert.deepEqual(changed.map(t => [t.path, t.worktreeCounts?.toJson()]), files.map(t => [t[0], t[3]]));
      assert.deepEqual(staged.map(t => [t.path, t.indexCounts?.toJson()]), files.map(t => [t[0], t[3]]));
    });

    test("counts the line of a new and of a deleted file that has only a byte order mark, in the worktree and in the index", async () => {
      const readAsync = async (index: FileState, worktree: FileState): Promise<unknown> => counts(await reader.countAsync(folders(), [entry("m.txt", index, worktree)], []));
      await repository.writeAsync("m.txt", mark);
      await repository.runGitAsync(["add", "--intent-to-add", "m.txt"]);
      const newInWorktree = await readAsync(FileState.Unmodified, FileState.Added);
      await repository.runGitAsync(["add", "m.txt"]);
      const newInIndex = await readAsync(FileState.Added, FileState.Unmodified);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Mark"]);
      await rm(path.join(repository.folder, "m.txt"));
      const goneInWorktree = await readAsync(FileState.Unmodified, FileState.Deleted);
      await repository.runGitAsync(["add", "m.txt"]);
      const goneInIndex = await readAsync(FileState.Deleted, FileState.Unmodified);

      assert.deepEqual([newInWorktree, newInIndex, goneInWorktree, goneInIndex],
        [[[null, { added: 1, removed: 0 }]], [[{ added: 1, removed: 0 }, null]], [[null, { added: 0, removed: 1 }]], [[{ added: 0, removed: 1 }, null]]]);
    });

    test("counts a renamed file's line endings and mark against its old name", async () => {
      const lines = Array.from({ length: 40 }, (_, index) => `line ${index}\n`).join("");
      await repository.writeAsync("old.txt", lines);
      await repository.runGitAsync(["add", "old.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Before"]);
      await repository.runGitAsync(["mv", "old.txt", "new.txt"]);
      await repository.writeAsync("new.txt", `${mark}${lines}`);
      await repository.runGitAsync(["add", "new.txt"]);

      const entries = await reader.countAsync(folders(), [new StatusEntry("new.txt", undefined, "old.txt", undefined, FileState.Renamed, FileState.Unmodified, null, null, null, null)], []);

      assert.deepEqual(counts(entries), [[{ added: 0, removed: 0, byteOrderMark: true }, null]]);
    });

    test("counts once more only when a file has both added and removed lines, and reads lines only of one with a single line changed, or, when it isn't new or deleted, added or removed", async () => {
      const commands: string[] = [];
      runner.starting = command => commands.push(command);
      const runsFor = async (after: string, state: FileState = FileState.Modified): Promise<number> => {
        commands.length = 0;
        await repository.writeAsync("a.txt", after);
        await reader.countAsync(folders(), [entry("a.txt", FileState.Unmodified, state)], []);
        return commands.length;
      };

      assert.deepEqual([await runsFor("a\nb\nc\n"), await runsFor("a\nb\n"), await runsFor("b\nc\n"), await runsFor("b\n")], [1, 2, 2, 3]);
      assert.deepEqual([await runsFor("a\nb\n", FileState.Added), await runsFor("", FileState.Deleted)], [1, 1]);
    });

    test("starts both counts at once from 1,000 files on, before the first tells whether a second is needed", async () => {
      const commands: string[] = [];
      runner.starting = command => commands.push(command);
      runner.answering = ["--numstat", "1\t0\ta.txt\0"];
      const runsFor = async (files: number): Promise<readonly boolean[]> => {
        commands.length = 0;
        await reader.countAsync(folders(), Array.from({ length: files }, (_, index) => entry(`${index}.txt`, FileState.Unmodified, FileState.Modified)), []);
        return commands.map(t => t.includes("--ignore-cr-at-eol"));
      };

      assert.deepEqual([await runsFor(999), await runsFor(1000)], [[false], [false, true]]);
    });

    test("asks about single changed lines in groups short enough for a command line, up to 1,000 files, leaving out a path that isn't UTF-8", async () => {
      const names = Array.from({ length: 1002 }, (_, index) => `${"n".repeat(100)}${index}.txt`);
      runner.answering = ["--numstat", names.map(t => `1\t1\t${t}\0`).join("")];
      const asked: string[] = [];
      runner.starting = command => {
        if (command.includes("--unified=0"))
          asked.push(command);
      };
      const odd = new StatusEntry(names[0] ?? "", "bg==", null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null);
      await reader.countAsync(folders(), [odd, ...names.slice(1).map(t => entry(t, FileState.Unmodified, FileState.Modified))], []);

      assert.deepEqual(names.filter(t => asked.some(u => u.includes(t))), names.slice(1, 1001));
      assert.ok(asked.length > 1 && asked.every(t => t.length < 10_000));
    });

    test("keeps git's own counts when the second count is cut or its contents are left out of the clone, and when the changed line can't be read", async () => {
      const lost = new ContentMissingException({ text: "missing", source: UntrustedSource.Repository });
      const readAsync = async (after: string): Promise<unknown> => {
        await repository.writeAsync("a.txt", after);
        return (await reader.countAsync(folders(), [entry("a.txt", FileState.Unmodified, FileState.Modified)], []))[0]?.worktreeCounts?.toJson();
      };
      const whole = { added: 1, removed: 1 };
      runner.truncating = "--numstat -z --no-color --no-ext-diff --no-textconv --no-relative --ignore-submodules=none --no-renames --ignore-cr-at-eol";
      assert.deepEqual(await readAsync("a\r\n"), whole);
      runner.truncating = null;
      runner.throwing = ["--ignore-cr-at-eol", lost];
      assert.deepEqual(await readAsync("a\r\n"), whole);
      runner.throwing = ["--unified=0", lost];
      assert.deepEqual(await readAsync(`${mark}a\n`), whole);
      runner.throwing = null;
      runner.answering = ["--unified=0", ["a.txt", "b.txt"].map(t => `:100644 100644 0123456 0123456 M\0${t}\0`).join("")];
      assert.deepEqual(await readAsync(`${mark}a\n`), whole);
      runner.answering = null;
      assert.deepEqual(await readAsync(`${mark}a\n`), { added: 0, removed: 0, byteOrderMark: true });
    });

    test("fails when git fails to print the changed line, and passes on any other failure of reading it", async () => {
      await repository.writeAsync("a.txt", "b\n");
      const changed = [entry("a.txt", FileState.Unmodified, FileState.Modified)];
      runner.failing = "--unified=0";
      await assert.rejects(reader.countAsync(folders(), changed, []), (error: unknown) => error instanceof GitFailedException && error.output?.text === "scripted failure\n");
      runner.failing = null;
      const failure = new Error("broken");
      runner.throwing = ["--unified=0", failure];
      await assert.rejects(reader.countAsync(folders(), changed, []), failure);
    });
  });

  test("counts files whose names read the same because they aren't UTF-8 each on its own", async () => {
    const blobAsync = async (text: string): Promise<string> => (await repository.runGitAsync(["hash-object", "-w", "--stdin"], text)).trim();
    const names = [["a\ufffdb.txt", "a\ufffdb.txt", undefined, "1\n"], ["a\\377b.txt", "a\ufffdb.txt", "Yf9iLnR4dA==", "1\n2\n"], ["a\\376b.txt", "a\ufffdb.txt", "Yf5iLnR4dA==", "1\n2\n3\n"]] as const;
    const records: string[] = [];
    for (const [quoted, , , text] of names)
      records.push(`100644 ${await blobAsync(text)}\t"${quoted}"\n`);
    await repository.runGitAsync(["update-index", "--index-info"], records.join(""));

    const entries = await reader.countAsync(folders(), names.map(([, file, bytes]) => entry(file, FileState.Added, FileState.Unmodified, bytes)), []);

    assert.deepEqual(entries.map(t => [t.pathBytes, t.indexCounts?.added]), [[undefined, 1], ["Yf9iLnR4dA==", 2], ["Yf5iLnR4dA==", 3]]);
  });

  test("reads a last record that ends without its NUL", async () => {
    runner.answering = ["--numstat", "1\t2\tlast.txt"];

    assert.deepEqual(counts(await reader.countAsync(folders(), [entry("last.txt", FileState.Modified, FileState.Unmodified)], [])), [[{ added: 1, removed: 2 }, null]]);
  });

  test("fails as unreadable on a record without both counts, on counts that aren't numbers and on a rename without its paths", async () => {
    for (const output of ["a.txt\0", "1\ta.txt\0", "x\t1\ta.txt\0", "1\t-\ta.txt\0", "1\t1\t\0old.txt\0"]) {
      runner.answering = ["--numstat", output];
      await assert.rejects(reader.countAsync(folders(), [entry("a.txt", FileState.Modified, FileState.Unmodified)], []), unreadable, JSON.stringify(output));
    }
  });

  test("counts only the sides that changed, and an untracked text file's own lines", async () => {
    await repository.writeAsync("a.txt", "one\ntwo\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "one\n");
    await repository.writeAsync("lines.txt", "x\ny");
    await repository.writeAsync("ended.txt", "x\n");
    await repository.writeAsync("empty.txt", "");
    await repository.writeAsync("binary.txt", Buffer.from([0x61, 0, 0x62]));

    const entries = await reader.countAsync(folders(), [
      entry("a.txt", FileState.Modified, FileState.Modified),
      entry("lines.txt", FileState.Untracked, FileState.Untracked),
      entry("ended.txt", FileState.Untracked, FileState.Untracked),
      entry("empty.txt", FileState.Untracked, FileState.Untracked),
      entry("binary.txt", FileState.Untracked, FileState.Untracked),
      entry("ignored.log", FileState.Ignored, FileState.Ignored)
    ], []);

    assert.deepEqual(counts(entries), [
      [{ added: 2, removed: 1 }, { added: 0, removed: 1 }],
      [null, { added: 2, removed: 0 }],
      [null, { added: 1, removed: 0 }],
      [null, { added: 0, removed: 0 }],
      [null, null],
      [null, null]
    ]);
  });

  test("runs no diff when no side changed, and counts none for a path that isn't UTF-8, a folder, a file that went away or one past 1 MiB", async () => {
    await repository.writeAsync("large.txt", "x\n".repeat(512 * 1024 + 1));
    const commands: string[] = [];
    runner.starting = command => commands.push(command);

    const entries = await reader.countAsync(folders(), [
      entry("caf\u00e9.txt", FileState.Untracked, FileState.Untracked, Buffer.from([0x63, 0x61, 0x66, 0xe9]).toString("base64")),
      entry(".git", FileState.Untracked, FileState.Untracked),
      entry("gone.txt", FileState.Untracked, FileState.Untracked),
      entry("large.txt", FileState.Untracked, FileState.Untracked)
    ], []);

    assert.deepEqual(counts(entries), [[null, null], [null, null], [null, null], [null, null]]);
    assert.deepEqual(commands, []);
  });

  test("counts none for a path swapped for a FIFO or a link to one after it was looked at, rather than waiting for a writer", async context => {
    context.skip(process.platform === "win32", "Windows has no FIFO in its file system, so no open there waits for a writer.");
    await repository.writeAsync("plain.txt", "a\n");
    const fileStats = await lstat(path.join(repository.folder, "plain.txt"));
    execFileSync("mkfifo", [path.join(repository.folder, "pipe")]);
    await symlink(path.join(repository.folder, "pipe"), path.join(repository.folder, "link"));
    vi.mocked(lstat).mockResolvedValueOnce(fileStats).mockResolvedValueOnce(fileStats);
    cleanUps.add(() => {
      vi.mocked(lstat).mockReset();
    });

    const entries = await reader.countAsync(folders(), [entry("pipe", FileState.Untracked, FileState.Untracked), entry("link", FileState.Untracked, FileState.Untracked)], []);

    assert.deepEqual(counts(entries), [[null, null], [null, null]]);
  });

  test("counts none for a file that went away or grew past the size it was given between its look and its read", async () => {
    await repository.writeAsync("small.txt", "a\n");
    await repository.writeAsync("grown.txt", "x\n".repeat(64));
    const smallStats = await lstat(path.join(repository.folder, "small.txt"));
    vi.mocked(lstat).mockResolvedValueOnce(smallStats).mockResolvedValueOnce(smallStats);
    cleanUps.add(() => {
      vi.mocked(lstat).mockReset();
    });

    const entries = await reader.countAsync(folders(), [entry("gone.txt", FileState.Untracked, FileState.Untracked), entry("grown.txt", FileState.Untracked, FileState.Untracked)], []);

    assert.deepEqual(counts(entries), [[null, null], [null, null]]);
  });

  test("fails on an untracked path it can't even ask the file system about, rather than counting none", async () => {
    await assert.rejects(reader.countAsync(folders(), [entry("a\0b.txt", FileState.Untracked, FileState.Untracked)], []), { code: "ERR_INVALID_ARG_VALUE" });
  });

  test("fails when a file it sized then fails to open for a reason other than its being unreadable, rather than counting none", async () => {
    await repository.writeAsync("plain.txt", "a\n");
    vi.mocked(open).mockRejectedValueOnce(new TypeError("refused"));
    cleanUps.add(() => {
      vi.mocked(open).mockReset();
    });

    await assert.rejects(reader.countAsync(folders(), [entry("plain.txt", FileState.Untracked, FileState.Untracked)], []), { name: "TypeError", message: "refused" });
  });

  test("stops counting untracked files once it has read 32 MiB", async () => {
    await repository.writeAsync("mebibyte.txt", "x\n".repeat(512 * 1024));

    const entries = await reader.countAsync(folders(), Array.from({ length: 33 }, () => entry("mebibyte.txt", FileState.Untracked, FileState.Untracked)), []);

    assert.deepEqual(entries.map(t => t.worktreeCounts?.added ?? null), [...Array.from({ length: 32 }, () => 512 * 1024), null]);
  });

  test("counts none when numstat's output was cut, and fails with git's errors marked untrusted when it fails", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "again\n");
    const changed = [entry("a.txt", FileState.Modified, FileState.Modified)];
    runner.truncating = "--numstat";

    assert.deepEqual(counts(await reader.countAsync(folders(), changed, [])), [[null, null]]);

    runner.truncating = null;
    const staged = (await repository.runGitAsync(["rev-parse", ":a.txt"])).trim();
    const object = path.join(repository.gitFolder, "objects", staged.slice(0, 2), staged.slice(2));
    await chmod(object, 0o644);
    await rm(object);
    await assert.rejects(reader.countAsync(folders(), changed, []), (error: unknown) => {
      assert.ok(error instanceof GitFailedException);
      assert.deepEqual([error.code, error.message, error.output?.source], [FailureCode.Unavailable, "git diff --numstat failed; its output comes with the failure as untrusted text.",
        UntrustedSource.Repository]);
      assert.match(error.output?.text ?? "", new RegExp(staged, "v"));
      return true;
    });
  });

  test("passes on a failure that isn't about contents left out of the clone", async () => {
    const failure = new Error("broken");
    const run = vi.spyOn(runner, "runAsync").mockRejectedValue(failure);
    onTestFinished(() => run.mockRestore());

    await assert.rejects(reader.countAsync(folders(), [entry("a.txt", FileState.Modified, FileState.Modified)], []), failure);
  });

  test("counts no lines of an untracked file that is one of the app's databases, and those of the others", async () => {
    const linked = await LinkedDatabase.createAsync("x\ny\n", cleanUps);
    await linked.linkAsync(repository.folder, "linked.txt");
    await repository.writeAsync("other.txt", "x\n");

    const entries = await new LineCountsReader(runner, linked.databases).countAsync(folders(),
      [entry("linked.txt", FileState.Untracked, FileState.Untracked), entry("other.txt", FileState.Untracked, FileState.Untracked)], []);

    assert.deepEqual(counts(entries), [[null, null], [null, { added: 1, removed: 0 }]]);
  });
});
