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
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import type { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import type { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FileTextsReading } from "../fixtures/file-texts-reading.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";
import type { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("FileTextsReader for the worktree's side", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let reading: FileTextsReading;

  beforeAll(async () => {
    template = await FileTextsReading.createTemplateAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    reading = await FileTextsReading.createAsync(template, cleanUps);
    repository = reading.repository;
    supervisor = reading.supervisor;
    runner = reading.runner;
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

  test("reads a worktree file or a blob past 4 MiB as binary", async () => {
    await repository.writeAsync("a.txt", "x".repeat(4 * 1024 * 1024 + 1));
    assert.equal((await reading.readAsync("a.txt", false))["binary"], true);
    await repository.writeAsync("a.txt", "changed\n");
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    scripted.truncating = "cat-file";

    assert.deepEqual([(await reading.readAsync("a.txt", false, new FileTextsReader(scripted, AppDatabases.none)))["binary"], (await reading.readAsync("a.txt", false))["binary"]], [true, false]);
  });

  test("reads a worktree file gone between its check and its read as empty, and fails when it is there but can't be read", async () => {
    const folders = await reading.foldersAsync();
    const gone = Object.assign(new Error("gone"), { code: "ENOENT" });
    const denied = Object.assign(new Error("denied"), { code: "EACCES" });
    vi.mocked(readFile).mockRejectedValueOnce(gone);
    const read = await new FileTextsReader(runner, AppDatabases.none).readAsync(folders, "a.txt", false);
    assert.deepEqual([read.modified, read.missing], ["", true]);
    vi.mocked(readFile).mockRejectedValueOnce(denied);
    await assert.rejects(new FileTextsReader(runner, AppDatabases.none).readAsync(folders, "a.txt", false), (error: unknown) => error === denied);
    vi.mocked(lstat).mockRejectedValueOnce(denied);

    await assert.rejects(new FileTextsReader(runner, AppDatabases.none).readAsync(folders, "a.txt", false), (error: unknown) => error === denied);
    assert.equal(String(vi.mocked(lstat).mock.calls.at(-1)?.[0]), path.join(folders.top, "a.txt"));
  });

  test("answers one of the app's databases as binary, without reading it", async () => {
    const linked = await LinkedDatabase.createAsync("changed\n", cleanUps);
    await linked.linkAsync(repository.folder, "a.txt");

    assert.deepEqual(await reading.readAsync("a.txt", false, new FileTextsReader(runner, linked.databases)),
      { path: "a.txt", original: "", modified: "", binary: true, missing: false });
  });
});
