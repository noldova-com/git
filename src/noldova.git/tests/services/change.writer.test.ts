/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, GitChangeParams, GitNames, UndoMode } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { LinesRefusedException } from "../../src/exceptions/lines-refused.exception.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { ChangeWriter } from "../../src/services/change.writer.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("ChangeWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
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
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    statuses = new StatusReader(runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  type ChangeRange = readonly [originalStart: number, originalEnd: number, modifiedStart: number, modifiedEnd: number];
  const changeOf = (file: string, range: ChangeRange): GitChangeParams => new GitChangeParams(repository.folder, file, ...range, "f1");
  const writeAsync = async (file: string, range: ChangeRange, staged: boolean): Promise<void> => {
    const folders = await repositories.readAsync(repository.folder);
    await new ChangeWriter(runner, new FilterOptionsReader(runner), changeOf(file, range), staged).runAsync(folders, await statuses.readAsync(folders));
  };
  const indexAsync = async (file: string = "a.txt"): Promise<string> => await repository.runGitAsync(["show", `:${file}`]);
  const commitAsync = async (file: string, content: string): Promise<void> => {
    await repository.writeAsync(file, content);
    await repository.runGitAsync(["add", "--", file]);
    await repository.runGitAsync(["commit", "--quiet", "-m", `Add ${file}`]);
  };
  const failed = (command: string) => (error: unknown): boolean =>
    error instanceof GitFailedException && error.command === command && !Object.isNull(error.output) && error.output.text.length > 0;
  class BreakingRunner extends ProgramRunner {
    private readonly breaks: (run: ProgramRun) => boolean;
    private broken: boolean = false;

    public constructor(breaks: (run: ProgramRun) => boolean) {
      super(supervisor.context);
      this.breaks = breaks;
    }

    public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
      if (!this.broken && this.breaks(run)) {
        this.broken = true;
        await writeFile(path.join(repository.gitFolder, "index"), "broken");
      }
      return await super.runAsync(run);
    }
  }
  const refused = (message: string) => (error: unknown): boolean =>
    error instanceof LinesRefusedException && error.code === FailureCode.Refused && Object.isNull(error.gitCode) && Object.isNull(error.output) && error.message === message;
  const unsupported = refused("Lines can be staged or unstaged only in a changed text file that keeps its name and mode. Stage or unstage the whole file. Nothing changed.");
  const notFound = refused("That change isn't in the file's changes as they are now, so nothing changed. Choose it again.");

  // Commits the first text, writes the second one, stages the change and then unstages all but it, giving the index after each.
  const indexesAsync = async (file: string, before: string, after: string, range: ChangeRange): Promise<readonly string[]> => {
    await commitAsync(file, before);
    await repository.writeAsync(file, after);
    await writeAsync(file, range, false);
    const staged = await indexAsync(file);
    await repository.runGitAsync(["add", "--", file]);
    await writeAsync(file, range, true);
    return [staged, await indexAsync(file)];
  };

  test("names its method by direction, undoes the index, never refuses up front and never asks: only the person's click makes one", async () => {
    const [stage, unstage] = [false, true].map(t => new ChangeWriter(runner, new FilterOptionsReader(runner), changeOf("a.txt", [0, 1, 0, 1]), t));

    stage?.refuse();

    assert.deepEqual([stage?.method, unstage?.method, stage?.undo, unstage?.undo, await stage?.requestAsync()],
      [GitNames.stageChangeMethod, GitNames.unstageChangeMethod, UndoMode.Index, UndoMode.Index, null]);
  });

  test("puts a change inside a block moved a level deeper in its place, and leaves the block's other lines as the index has them", async () => {
    const before = "top\na\nb\nc\nd\nend\n";
    const after = "top\n  a\n  x\n  y\n  c\n  d\nend\n";

    assert.deepEqual(await indexesAsync("block.txt", before, after, [2, 3, 2, 4]), ["top\na\n  x\n  y\nc\nd\nend\n", "top\n  a\nb\n  c\n  d\nend\n"]);
    assert.equal(await readFile(path.join(repository.folder, "block.txt"), "utf8"), after);
  });

  test("puts a change that only adds lines, and one that only removes them, in its place inside such a block", async () => {
    assert.deepEqual(await indexesAsync("add.txt", "a\nb\nc\n", "  a\n  x\n  b\n  c\n", [1, 1, 1, 2]), ["a\n  x\nb\nc\n", "  a\n  b\n  c\n"]);
    assert.deepEqual(await indexesAsync("remove.txt", "a\nx\nb\nc\n", "  a\n  b\n  c\n", [1, 2, 1, 1]), ["a\nb\nc\n", "  a\nx\n  b\n  c\n"]);
  });

  test("puts a change in its place in a file whose line endings changed", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "false"]);

    assert.deepEqual(await indexesAsync("endings.txt", "a\nb\nc\n", "a\r\nx\r\nc\r\n", [1, 2, 1, 2]), ["a\nx\r\nc\n", "a\r\nb\nc\r\n"]);
  });

  test("counts a lone carriage return as a line's end, as the diff view does", async () => {
    assert.deepEqual(await indexesAsync("return.txt", "a\rb\nc\nd\n", "a\rb\nx\nd\n", [2, 3, 2, 3]), ["a\rb\nx\nd\n", "a\rb\nc\nd\n"]);
  });

  test("changes the last line, adds lines after it and removes it, with and without a break at the file's end", async () => {
    const cases: readonly (readonly [string, string, ChangeRange])[] = [
      ["a\nb", "a\nb\n", [2, 2, 2, 3]], ["a\nb\n", "a\nb", [2, 3, 2, 2]], ["a\nb", "a\nb\nc", [2, 2, 2, 3]], ["a\nb\nc", "a\nb", [2, 3, 2, 2]],
      ["a\nb", "a\nx", [1, 2, 1, 2]], ["a\nb\n", "a\nx", [1, 3, 1, 2]], ["a\n", "a\nb\n", [1, 1, 1, 2]], ["a\r\nb", "a\r\nb\r\nc", [2, 2, 2, 3]], ["a", "b\n", [0, 1, 0, 2]]
    ];

    for (const [index, [before, after, range]] of cases.entries())
      assert.deepEqual(await indexesAsync(`end-${index}.txt`, before, after, range), [after, before], JSON.stringify([before, after]));
  });

  test("stages one change of a long file and leaves its other changes out", async () => {
    const numbers: readonly string[] = Array.from({ length: 40 }, (_, index) => `${index + 1}\n`);
    const after = ["one\n", ...numbers.slice(1, 29), "thirty\n", ...numbers.slice(30)].join("");

    assert.deepEqual(await indexesAsync("long.txt", numbers.join(""), after, [29, 30, 29, 30]),
      [[...numbers.slice(0, 29), "thirty\n", ...numbers.slice(30)].join(""), ["one\n", ...numbers.slice(1)].join("")]);
  });

  test("keeps bytes that aren't UTF-8", async () => {
    const file = path.join(repository.folder, "bytes.txt");
    await writeFile(file, Buffer.from([0xe9, 0x0a, 0x61, 0x0a]));
    await repository.runGitAsync(["add", "bytes.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add bytes"]);
    await writeFile(file, Buffer.from([0xe9, 0x0a, 0xff, 0x0a]));

    await writeAsync("bytes.txt", [1, 2, 1, 2], false);

    assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "M  bytes.txt\n");
  });

  test("refuses a file with no changes, and a change the file doesn't hold, before git applies anything", async () => {
    await assert.rejects(writeAsync("a.txt", [0, 1, 0, 1], false), unsupported);
    await commitAsync("long.txt", "1\n2\n3\n");
    await repository.writeAsync("long.txt", "1\ntwo\n3\n");

    for (const range of [[8, 9, 1, 2], [1, 2, 8, 9], [1, 4, 1, 2], [1, 2, 1, 4], [0, 1, 0, 1]] as const)
      await assert.rejects(writeAsync("long.txt", range, false), notFound);

    assert.equal(await indexAsync("long.txt"), "1\n2\n3\n");
  });

  test("fails with git's output when git can't read the diff or refuses the patch, and a held index.lock as git's own lock failure", async () => {
    await repository.writeAsync("a.txt", "b\n");
    const folders = await repositories.readAsync(repository.folder);
    const status = await statuses.readAsync(folders);
    const index: Buffer = await readFile(path.join(repository.gitFolder, "index"));
    const runAsync = async (breaks: (run: ProgramRun) => boolean): Promise<void> => {
      const breaking: ProgramRunner = new BreakingRunner(breaks);
      await new ChangeWriter(breaking, new FilterOptionsReader(breaking), changeOf("a.txt", [0, 1, 0, 1]), false).runAsync(folders, status);
    };

    await assert.rejects(runAsync(run => run.arguments.includes("diff")), failed("diff"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await assert.rejects(runAsync(run => run.input.length > 0), failed("apply"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");
    await assert.rejects(writeAsync("a.txt", [0, 1, 0, 1], false), (error: unknown) => error instanceof IndexLockedException);

    assert.equal(await indexAsync(), "a\n");
  });
});
