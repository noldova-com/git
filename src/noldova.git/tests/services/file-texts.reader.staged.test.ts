/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import type { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FileTextsReading } from "../fixtures/file-texts-reading.fixture.ts";
import type { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedFailure } from "../fixtures/scripted-failure.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("FileTextsReader for staged changes and git's blobs", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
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
  });

  afterEach(async () => {
    await cleanUps.runAsync();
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

  test("reads a staged rename's original at the path it came from, a new file's as empty, and its later change against the index alone", async () => {
    await repository.runGitAsync(["mv", "a.txt", "moved.txt"]);
    await repository.writeAsync("moved.txt", "staged\n");
    await repository.writeAsync("n.txt", "new\n");
    await repository.runGitAsync(["add", "."]);
    await repository.writeAsync("moved.txt", "later\n");

    assert.deepEqual([await reading.readAsync("moved.txt", true, undefined, "a.txt"), await reading.readAsync("n.txt", true), await reading.readAsync("moved.txt", false)], [
      { path: "moved.txt", original: "a\n", modified: "staged\n", binary: false, missing: false },
      { path: "n.txt", original: "", modified: "new\n", binary: false, missing: false },
      { path: "moved.txt", original: "staged\n", modified: "later\n", binary: false, missing: false }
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

  test("fails with git's errors as untrusted text when a list or a blob read fails, or a list is cut short", async () => {
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    const scripted = new ScriptedRunnerFixture(supervisor.context);

    for (const failure of [new ScriptedFailure("ls-files", 1), new ScriptedFailure("ls-tree", 128), new ScriptedFailure("cat-file", 128)]) {
      scripted.failing = failure.command;
      scripted.failingCode = failure.code;
      await assert.rejects(reading.readAsync("a.txt", true, new FileTextsReader(scripted, AppDatabases.none)), (error: unknown) =>
        error instanceof GitFailedException && error.output?.text === "scripted failure\n", failure.command);
    }
    scripted.failing = null;
    for (const truncating of ["ls-files", "ls-tree"]) {
      scripted.truncating = truncating;
      await assert.rejects(reading.readAsync("a.txt", true, new FileTextsReader(scripted, AppDatabases.none)), (error: unknown) => error instanceof GitFailedException, truncating);
    }
  });
});
