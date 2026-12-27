/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";

import { beforeEach, describe, test, vi } from "vitest";

import { ProcessExit } from "@noldova/desktop.runtime";
import { LineKind } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { LinesRefusedException } from "../../src/exceptions/lines-refused.exception.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { IndexPatcher } from "../../src/services/index-patcher.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

describe("IndexPatcher", () => {
  const folders = new RepositoryFolders(path.resolve("/r"), path.resolve("/r/.git"), path.resolve("/r/.git"));
  const [OLD, NEW] = ["a".repeat(40), "b".repeat(40)];
  const entry = (modes: string, change: string): string => `:${modes} ${OLD} ${NEW} ${change}\0a.txt\0`;
  const header = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n";
  const changed = Buffer.concat([
    Buffer.from(`${entry("100644 100644", "M")}\0${header}@@ -1,3 +1,3 @@\n keep\r\n-`),
    Buffer.from("caf\u00e9\n", "latin1"),
    Buffer.from("+new\n end\n")
  ]);
  let runs: ProgramRun[];
  let result: ProgramResult;
  let patcher: IndexPatcher;

  const answer = (output: Buffer): ProgramResult => new ProgramResult(new ProcessExit(0, null), output, Buffer.alloc(0), false);
  const failed = new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: no\n"), false);
  const isGitFailure = (command: string) => (error: unknown): boolean =>
    error instanceof GitFailedException && error.command === command && error.output?.text === "fatal: no\n";

  const patcherOf = (file: string): IndexPatcher => {
    const runner = new ProgramRunner(new MissingProgram());
    vi.spyOn(runner, "runAsync").mockImplementation(run => {
      runs.push(run);
      return Promise.resolve(result);
    });
    const filters = new FilterOptionsReader(runner);
    vi.spyOn(filters, "readAsync").mockResolvedValue(["-c", "filter.x.clean="]);
    return new IndexPatcher(runner, filters, file);
  };

  beforeEach(() => {
    runs = [];
    result = answer(changed);
    patcher = patcherOf("a.txt");
  });

  test("reads the file's whole diff as git's own rows, byte for byte, and the lines a person sees", async () => {
    const diff = await patcher.readAsync(folders.top, false);

    assert.deepEqual(diff.rows, [" keep\r\n", "-caf\u00e9\n", "+new\n", " end\n"]);
    assert.deepEqual(diff.lines.map(t => t.kind), [LineKind.Context, LineKind.Removed, LineKind.Added, LineKind.Context]);
    assert.deepEqual([diff.lines[0]?.text, diff.lines[2]?.text], ["keep\r", "new"]);
  });

  test("asks for the one file with every line around its changes and its filters off, from the index only for staged changes", async () => {
    await patcher.readAsync(folders.top, false);
    await patcher.readAsync(folders.top, true);

    for (const run of runs) {
      assert.deepEqual([run.workingFolder, run.arguments.slice(0, 2), run.arguments.slice(-2)], [folders.top, ["-c", "filter.x.clean="], ["--", "a.txt"]]);
      assert.ok(run.arguments.includes("--unified=100000000"));
    }
    assert.deepEqual(runs.map(t => t.arguments.includes("--cached")), [false, true]);
  });

  test("reads a staged rename by both its paths, and refuses one that changes the mode too", async () => {
    const renamed = (modes: string): Buffer => Buffer.from(`:${modes} ${OLD} ${NEW} R090\0old.txt\0a.txt\0\0diff --git a/old.txt b/a.txt\nsimilarity index 90%\n`
      + "rename from old.txt\nrename to a.txt\n--- a/old.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n");
    result = answer(renamed("100644 100644"));

    const diff = await patcher.readAsync(folders.top, true, undefined, "old.txt");

    assert.deepEqual(diff.rows, [" keep\n", "-old\n", "+new\n"]);
    assert.deepEqual(runs.map(t => t.arguments.slice(-3)), [["--", "old.txt", "a.txt"]]);
    result = answer(renamed("100644 100755"));
    await assert.rejects(patcher.readAsync(folders.top, true, undefined, "old.txt"), t => t instanceof LinesRefusedException);
  });

  test("refuses a file that isn't a changed text file of one mode", async () => {
    const refused = [
      `${entry("100644 100755", "M")}\0diff --git a/a.txt b/a.txt\nold mode 100644\nnew mode 100755\n@@ -1 +1 @@\n-a\n+b\n`,
      `${entry("000000 100644", "A")}\0diff --git a/a.txt b/a.txt\nnew file mode 100644\n--- /dev/null\n+++ b/a.txt\n@@ -0,0 +1 @@\n+a\n`,
      `${entry("100644 100644", "M")}\0diff --git a/a.txt b/a.txt\nBinary files a/a.txt and b/a.txt differ\n`,
      ""
    ];

    for (const output of refused) {
      result = answer(Buffer.from(output));
      await assert.rejects(patcher.readAsync(folders.top, false), t => t instanceof LinesRefusedException, output);
    }
  });

  test("applies the hunk to the index only, as a patch of the file, whose name is quoted where git quotes it", async () => {
    result = answer(Buffer.alloc(0));
    const hunk = Buffer.from("@@ -1 +1 @@\n-a\n+b\n");

    await patcher.applyAsync(folders, hunk);
    await patcherOf("t\tb.txt").applyAsync(folders, hunk);

    for (const run of runs) {
      assert.deepEqual(run.arguments, ["apply", "--cached", "--recount", "--whitespace=nowarn", "-"]);
      assert.deepEqual([run.workingFolder, run.gitFolder, run.commonGitFolder], [folders.top, folders.gitFolder, folders.commonGitFolder]);
    }
    assert.deepEqual(runs.map(t => t.input.toString("utf8")), [
      `${header}@@ -1 +1 @@\n-a\n+b\n`,
      'diff --git "a/t\\tb.txt" "b/t\\tb.txt"\n--- "a/t\\tb.txt"\n+++ "b/t\\tb.txt"\n@@ -1 +1 @@\n-a\n+b\n'
    ]);
  });

  test("passes on git's failure, with what it said and the command it was", async () => {
    result = failed;

    await assert.rejects(patcher.readAsync(folders.top, false), isGitFailure("diff"));
    await assert.rejects(patcher.applyAsync(folders, Buffer.alloc(0)), isGitFailure("apply"));
  });
});
