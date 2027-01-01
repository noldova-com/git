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

  test("says a byte order mark is all that an empty file got or lost, on each side, but not for a new or a deleted file", async () => {
    const readAsync = async (staged: boolean): Promise<unknown> => (await reading.describeAsync("m.txt", staged))["byteOrderMark"] ?? null;
    const stepAsync = async (text: string | null): Promise<readonly unknown[]> => {
      if (Object.isNull(text))
        await rm(path.join(repository.folder, "m.txt"));
      else
        await repository.writeAsync("m.txt", text);
      const changed = await readAsync(false);
      await repository.runGitAsync(["add", "m.txt"]);
      const staged = await readAsync(true);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Step"]);
      return [changed, staged];
    };

    assert.deepEqual([await stepAsync("\ufeff"), await stepAsync(""), await stepAsync("\ufeff"), await stepAsync(null)], [[null, null], [false, false], [true, true], [null, null]]);
  });

  test("tells a staged deletion from an empty staged file and from a file in conflict, and none is missing in an unstaged change", async () => {
    await repository.writeAsync("gone.txt", "text\n");
    await repository.runGitAsync(["add", "gone.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Gone"]);
    const readAsync = async (staged: boolean): Promise<readonly unknown[]> => {
      const { original, modified, missing, stagedMissing } = await reading.describeAsync("gone.txt", staged);
      return [original, modified, missing, stagedMissing ?? false];
    };
    await repository.writeAsync("gone.txt", "");
    const unstaged = await readAsync(false);
    await repository.runGitAsync(["add", "gone.txt"]);
    const empty = await readAsync(true);
    await repository.runGitAsync(["rm", "--quiet", "--cached", "gone.txt"]);
    const deleted = await readAsync(true);
    const blob = (await repository.runGitAsync(["rev-parse", "HEAD:gone.txt"])).trim();
    await repository.runGitAsync(["update-index", "--index-info"], [1, 2, 3].map(t => `100644 ${blob} ${t}\tgone.txt\n`).join(""));

    assert.deepEqual([unstaged, empty, deleted, await readAsync(true)],
      [["text\n", "", false, false], ["text\n", "", false, false], ["text\n", "", false, true], ["text\n", "", false, false]]);
  });

  test("says how the line endings and the byte order mark changed, on each side, beside changed lines and under a new name, and nothing where they stayed", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "false"]);
    const lines = Array.from({ length: 40 }, (_, index) => `line ${index}\n`).join("");
    const returns = lines.replaceAll("\n", "\r\n");
    const readAsync = async (staged: boolean, original: string | null = null, file: string = "c.txt"): Promise<unknown> => {
      const { lineEnds, byteOrderMark } = await reading.describeAsync(file, staged, original);
      return [lineEnds ?? null, byteOrderMark ?? null];
    };
    await repository.writeAsync("c.txt", lines);
    await repository.runGitAsync(["add", "c.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Lines"]);
    await repository.writeAsync("c.txt", returns);
    const changed = await readAsync(false);
    await repository.runGitAsync(["add", "c.txt"]);
    const staged = await readAsync(true);
    await repository.writeAsync("c.txt", `\ufeff${lines.replace("line 7", "line seven")}`);
    const back = await readAsync(false);
    await repository.writeAsync("c.txt", returns.replace("line 7", "line seven"));
    const same = await readAsync(false);
    await repository.runGitAsync(["mv", "c.txt", "d.txt"]);
    const renamed = await readAsync(true, "c.txt", "d.txt");
    await repository.writeAsync("n.txt", "\ufeffnew\r\n");
    const added = await readAsync(false, null, "n.txt");

    assert.deepEqual([changed, staged, back, same, renamed, added], [["ToCrLf", null], ["ToCrLf", null], ["ToLf", true], [null, null], ["ToCrLf", null], [null, null]]);
  });

  test("says a removed mark, and nothing for line endings that git itself converts", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "false"]);
    await repository.writeAsync("c.txt", "\ufeffone\n");
    await repository.runGitAsync(["add", "c.txt"]);
    await repository.writeAsync("c.txt", "one\n");
    const removed = await reading.describeAsync("c.txt", false);
    await repository.runGitAsync(["config", "core.autocrlf", "true"]);
    await repository.writeAsync("a.txt", "a\r\nb\r\n");
    const converted = await reading.describeAsync("a.txt", false);

    assert.deepEqual([removed["byteOrderMark"], converted], [false, { path: "a.txt", original: "a\n", modified: "a\r\nb\r\n", binary: false, missing: false }]);
  });

  test("fails when git can't compare the line endings, and says nothing for a file its diff leaves out", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "false"]);
    await repository.writeAsync("a.txt", "a\r\n");
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    scripted.failing = "--unified=0";
    await assert.rejects(reading.describeAsync("a.txt", false, null, new FileTextsReader(scripted, AppDatabases.none)), GitFailedException);
    scripted.failing = null;
    scripted.answering = ["--unified=0", ""];

    assert.equal((await reading.describeAsync("a.txt", false, null, new FileTextsReader(scripted, AppDatabases.none)))["lineEnds"], undefined);
  });

  test("leaves out a leading byte order mark on each side and keeps carriage returns", async () => {
    await repository.writeAsync("a.txt", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("one\r\ntwo\r\n")]));
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("one\r\nthree\r\n")]));

    assert.deepEqual([await reading.readAsync("a.txt", true), await reading.readAsync("a.txt", false)], [
      { path: "a.txt", original: "a\n", modified: "one\r\ntwo\r\n", binary: false, missing: false, byteOrderMark: true },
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
      { path: "b.txt", original: "b\n", modified: "", binary: false, missing: false, stagedMissing: true }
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
