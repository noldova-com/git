/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { FileOutsideRepositoryException } from "../../src/exceptions/file-outside-repository.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FileTextsReading } from "../fixtures/file-texts-reading.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("FileTextsReader", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let reading: FileTextsReading;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    await template.writeAsync("b.txt", "b\n");
    await template.writeAsync("d.bin", Buffer.from([0, 1, 2, 10]));
    await template.runGitAsync(["add", "."]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Base"]);
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    reading = new FileTextsReading(repository, runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("reads an unstaged change as the index's text against the worktree file's", async () => {
    await repository.writeAsync("a.txt", "changed\n");

    assert.deepEqual(await reading.readAsync("a.txt", false), { path: "a.txt", original: "a\n", modified: "changed\n", binary: false, missing: false });
  });

  test("reads an untracked file with an empty original, and a file deleted from the worktree or under a deleted folder with an empty modified", async () => {
    await repository.writeAsync("n.txt", "new\n");
    await rm(path.join(repository.folder, "b.txt"));
    await mkdir(path.join(repository.folder, "dir"));
    await repository.writeAsync(path.join("dir", "c.txt"), "c\n");
    await repository.runGitAsync(["add", "dir"]);
    await rm(path.join(repository.folder, "dir"), { recursive: true });

    assert.deepEqual([await reading.readAsync("n.txt", false), await reading.readAsync("b.txt", false), await reading.readAsync("dir/c.txt", false)], [
      { path: "n.txt", original: "", modified: "new\n", binary: false, missing: false },
      { path: "b.txt", original: "b\n", modified: "", binary: false, missing: true },
      { path: "dir/c.txt", original: "c\n", modified: "", binary: false, missing: true }
    ]);
  });

  test("leaves out a leading byte order mark on each side and keeps carriage returns", async () => {
    await repository.writeAsync("a.txt", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("one\r\ntwo\r\n")]));
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("one\r\nthree\r\n")]));

    assert.deepEqual([await reading.readAsync("a.txt", true), await reading.readAsync("a.txt", false)], [
      { path: "a.txt", original: "a\n", modified: "one\r\ntwo\r\n", binary: false, missing: false },
      { path: "a.txt", original: "one\r\ntwo\r\n", modified: "one\r\nthree\r\n", binary: false, missing: false }
    ]);
  });

  test("reads the index's line feeds against the worktree file's carriage returns with core.autocrlf on", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "true"]);
    await repository.writeAsync("c.txt", "one\r\ntwo\r\n");
    await repository.runGitAsync(["add", "c.txt"]);
    await repository.writeAsync("c.txt", "one\r\nthree\r\n");

    assert.deepEqual(await reading.readAsync("c.txt", false), { path: "c.txt", original: "one\ntwo\n", modified: "one\r\nthree\r\n", binary: false, missing: false });
  });

  test("refuses to read a worktree file through a folder link that leads outside the repository", async () => {
    const outside = path.join(repository.root, "outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "x.txt"), "x\n");
    await symlink(outside, path.join(repository.folder, "linked"), "junction");

    await assert.rejects(reading.readAsync(path.join("linked", "x.txt"), false), FileOutsideRepositoryException);
  });

  test("reads a staged change as HEAD's text against the index's, keeping the worktree's later change out", async () => {
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "later\n");

    assert.deepEqual(await reading.readAsync("a.txt", true), { path: "a.txt", original: "a\n", modified: "staged\n", binary: false, missing: false });
  });

  test("reads a staged new file with an empty original, and a staged deletion with an empty modified", async () => {
    await repository.writeAsync("n.txt", "new\n");
    await repository.runGitAsync(["add", "n.txt"]);
    await repository.runGitAsync(["rm", "--quiet", "b.txt"]);

    assert.deepEqual([await reading.readAsync("n.txt", true), await reading.readAsync("b.txt", true)], [
      { path: "n.txt", original: "", modified: "new\n", binary: false, missing: false },
      { path: "b.txt", original: "b\n", modified: "", binary: false, missing: false }
    ]);
  });

  test("reads a staged file before the branch's first commit with an empty original", async () => {
    await repository.runGitAsync(["checkout", "--quiet", "--orphan", "fresh"]);

    assert.deepEqual(await reading.readAsync("a.txt", true), { path: "a.txt", original: "", modified: "a\n", binary: false, missing: false });
  });

  test("reads a binary file, a side that isn't UTF-8, a link and a folder in the file's place as binary, with no texts", async () => {
    await repository.writeAsync("d.bin", Buffer.from([0, 1, 3, 10]));
    assert.deepEqual(await reading.readAsync("d.bin", false), { path: "d.bin", original: "", modified: "", binary: true, missing: false });
    await repository.writeAsync("a.txt", Buffer.from("caf\xe9\n", "latin1"));
    assert.equal((await reading.readAsync("a.txt", false))["binary"], true);
    await repository.runGitAsync(["add", "a.txt"]);
    assert.equal((await reading.readAsync("a.txt", true))["binary"], true);
    const blob = (await repository.runGitAsync(["hash-object", "-w", "b.txt"])).trim();
    await repository.runGitAsync(["update-index", "--add", "--cacheinfo", `120000,${blob},link`]);
    assert.deepEqual(await reading.readAsync("link", true), { path: "link", original: "", modified: "", binary: true, missing: false });
    await rm(path.join(repository.folder, "b.txt"));
    await mkdir(path.join(repository.folder, "b.txt"));

    assert.equal((await reading.readAsync("b.txt", false))["binary"], true);
  });

  test("reads a worktree file or a blob past 4 MiB as binary", async () => {
    await repository.writeAsync("a.txt", "x".repeat(4 * 1024 * 1024 + 1));
    assert.equal((await reading.readAsync("a.txt", false))["binary"], true);
    await repository.writeAsync("a.txt", "changed\n");
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    scripted.truncating = "cat-file";

    assert.deepEqual([(await reading.readAsync("a.txt", false, new FileTextsReader(scripted)))["binary"], (await reading.readAsync("a.txt", false))["binary"]], [true, false]);
  });

  test("fails with git's errors as untrusted text when a list or a blob read fails, or a list is cut short", async () => {
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    const scripted = new ScriptedRunnerFixture(supervisor.context);

    for (const [failing, code] of [["ls-files", 1], ["ls-tree", 128], ["cat-file", 128]] as const) {
      scripted.failing = failing;
      scripted.failingCode = code;
      await assert.rejects(reading.readAsync("a.txt", true, new FileTextsReader(scripted)), (error: unknown) =>
        error instanceof GitFailedException && error.output?.text === "scripted failure\n", failing);
    }
    scripted.failing = null;
    for (const truncating of ["ls-files", "ls-tree"]) {
      scripted.truncating = truncating;
      await assert.rejects(reading.readAsync("a.txt", true, new FileTextsReader(scripted)), (error: unknown) => error instanceof GitFailedException, truncating);
    }
  });

  test("reads a worktree file gone between its check and its read as empty, and fails when it is there but can't be read", async () => {
    const folders = await reading.foldersAsync();
    const gone = Object.assign(new Error("gone"), { code: "ENOENT" });
    const denied = Object.assign(new Error("denied"), { code: "EACCES" });
    vi.mocked(readFile).mockRejectedValueOnce(gone);
    const read = await new FileTextsReader(runner).readAsync(folders, "a.txt", false);
    assert.deepEqual([read.modified, read.missing], ["", true]);
    vi.mocked(readFile).mockRejectedValueOnce(denied);
    await assert.rejects(new FileTextsReader(runner).readAsync(folders, "a.txt", false), (error: unknown) => error === denied);
    vi.mocked(lstat).mockRejectedValueOnce(denied);

    await assert.rejects(new FileTextsReader(runner).readAsync(folders, "a.txt", false), (error: unknown) => error === denied);
    assert.equal(String(vi.mocked(lstat).mock.calls.at(-1)?.[0]), path.join(folders.top, "a.txt"));
  });
});
