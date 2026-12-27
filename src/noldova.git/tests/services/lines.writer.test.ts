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

import { DiffScope, DiffScopeKind, FailureCode, GitNames, LineKind, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { LinesWriting } from "../fixtures/lines-writing.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("LinesWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let writing: LinesWriting;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    writing = await LinesWriting.createAsync(template, cleanUps);
    repository = writing.repository;
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const failed = (command: string) => (error: unknown): boolean =>
    error instanceof GitFailedException && error.command === command && !Object.isNull(error.output) && error.output.text.length > 0;
  class BreakingRunner extends ProgramRunner {
    private readonly breaks: (run: ProgramRun) => boolean;
    private broken: boolean = false;

    public constructor(breaks: (run: ProgramRun) => boolean) {
      super(writing.supervisor.context);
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
  const unsupported = LinesWriting.refused("Lines can be staged or unstaged only in a changed text file that keeps its mode. Stage or unstage the whole file. Nothing changed.");
  const changed = (error: unknown): boolean => error instanceof FileChangedException && error.code === FailureCode.Stale;
  const same = LinesWriting.refused("The chosen lines leave the staged text as it is, so nothing changed.");
  const notChosen = LinesWriting.refused("Not every chosen line is an added or removed line of that file's changes, so nothing changed. Choose the lines again.");

  test("names its method by direction, undoes the index, never refuses up front and never asks: only the person's click makes one", async () => {
    const stage = new LinesWriter(writing.runner, new FilterOptionsReader(writing.runner), "a.txt", [0], [], false);
    const unstage = new LinesWriter(writing.runner, new FilterOptionsReader(writing.runner), "a.txt", [0], [], true);

    stage.refuse();

    assert.deepEqual([stage.method, unstage.method, stage.undo, unstage.undo, await stage.requestAsync()],
      [GitNames.stageLinesMethod, GitNames.unstageLinesMethod, UndoMode.Index, UndoMode.Index, null]);
  });

  test("stages a chosen added line in the place of the chosen removed one and drops an unchosen added one, leaving the working folder as it is", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");

    await writing.writeAsync("a.txt", [0, 2], false);

    assert.deepEqual([await writing.indexAsync(), await readFile(path.join(repository.folder, "a.txt"), "utf8")], ["c\n", "b\nc\n"]);
  });

  test("stages a last line's added or removed line break, and a line appended after a last line without one, from the pair of last lines git shows for each", async () => {
    await writing.commitAsync("add.txt", "a\nb");
    await writing.commitAsync("remove.txt", "a\nb\n");
    await writing.commitAsync("append.txt", "a\nb");
    await repository.writeAsync("add.txt", "a\nb\n");
    await repository.writeAsync("remove.txt", "a\nb");
    await repository.writeAsync("append.txt", "a\nb\nc");

    await writing.writeAsync("add.txt", [1, 3], false);
    await writing.writeAsync("remove.txt", [1, 2], false);
    await writing.writeAsync("append.txt", [1, 3, 4], false);

    assert.deepEqual([await writing.indexAsync("add.txt"), await writing.indexAsync("remove.txt"), await writing.indexAsync("append.txt")], ["a\nb\n", "a\nb", "a\nb\nc"]);
  });

  test("stages the same last-line pairs in a file whose index keeps carriage returns", async () => {
    await writing.commitAsync("add.txt", "a\r\nb");
    await writing.commitAsync("remove.txt", "a\r\nb\r\n");
    await writing.commitAsync("append.txt", "a\r\nb");
    await repository.writeAsync("add.txt", "a\r\nb\r\n");
    await repository.writeAsync("remove.txt", "a\r\nb");
    await repository.writeAsync("append.txt", "a\r\nb\r\nc");

    await writing.writeAsync("add.txt", [1, 3], false);
    await writing.writeAsync("remove.txt", [1, 2], false);
    await writing.writeAsync("append.txt", [1, 3, 4], false);

    assert.deepEqual([await writing.indexAsync("add.txt"), await writing.indexAsync("remove.txt"), await writing.indexAsync("append.txt")], ["a\r\nb\r\n", "a\r\nb", "a\r\nb\r\nc"]);
  });

  test("unstages chosen lines of a staged rename, which stays renamed, and refuses lines it no longer has as stale", async () => {
    const lines: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await writing.commitAsync("old.txt", lines.join(""));
    await repository.runGitAsync(["mv", "old.txt", "new.txt"]);
    await repository.writeAsync("new.txt", ["one\n", ...lines.slice(1), "21\n"].join(""));
    await repository.runGitAsync(["add", "new.txt"]);
    const shown = (await new DiffReader(writing.runner).readAsync(repository.folder, new DiffScope(DiffScopeKind.Staged), ["old.txt", "new.txt"])).files.flatMap(t => t.hunks);
    const added = shown.flatMap(t => t.lines).findIndex(t => t.kind === LineKind.Added && t.text === "21");

    await writing.writeAsync("new.txt", [added], true, shown);
    await assert.rejects(writing.writeAsync("new.txt", [added], true, shown), changed);

    assert.equal(await writing.indexAsync("new.txt"), ["one\n", ...lines.slice(1)].join(""));
    assert.match(await repository.runGitAsync(["diff", "--cached", "--name-status"]), /^R\d+\told\.txt\tnew\.txt\n$/u);
  });

  test("refuses lines that leave the staged text as it is, such as a line that only gets the byte order mark of a first one that stays", async () => {
    await writing.commitAsync("same.txt", "\uFEFFa\nb\n");
    await repository.writeAsync("same.txt", "\uFEFFb\n");

    await assert.rejects(writing.writeAsync("same.txt", [1, 2], false), same);

    assert.equal(await writing.indexAsync("same.txt"), "\uFEFFa\nb\n");
  });

  test("refuses as stale lines shown before the file changed, though the same places still hold changes, and lines of a change not shown", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await writing.commitAsync("moved.txt", numbers.join(""));
    await repository.writeAsync("moved.txt", ["one\n", ...numbers.slice(1)].join(""));
    const shown = await writing.shownAsync("moved.txt", false);

    const rest = numbers.slice(1, 19);
    for (const after of [["uno\n", ...rest, "20\n"], ["p\n", "one\n", ...rest, "20\n"], ["one\n", ...rest, "twenty\n"], ["one\n", ...rest, "20"]]) {
      await repository.writeAsync("moved.txt", after.join(""));
      await assert.rejects(writing.writeAsync("moved.txt", [0, 1], false, shown), changed);
    }
    await repository.writeAsync("moved.txt", ["one\n", ...numbers.slice(1)].join(""));
    await assert.rejects(writing.writeAsync("moved.txt", [0, 1], false, [...shown, ...shown]), changed);

    assert.equal(await writing.indexAsync("moved.txt"), numbers.join(""));
  });

  test("stages a first line of a file whose last line, far from it, has no break", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await writing.commitAsync("cut.txt", `${numbers.join("")}end`);
    await repository.writeAsync("cut.txt", `${["one\n", ...numbers.slice(1)].join("")}end`);

    await writing.writeAsync("cut.txt", [0, 1], false);

    assert.equal(await writing.indexAsync("cut.txt"), `${["one\n", ...numbers.slice(1)].join("")}end`);
  });

  test("keeps the bytes of a file that isn't UTF-8", async () => {
    await repository.writeAsync("latin.txt", Buffer.from([0xe9, 0x0a, 0x62, 0x0a]));
    await repository.runGitAsync(["add", "latin.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add latin.txt"]);
    await repository.writeAsync("latin.txt", Buffer.from([0xe9, 0x0a, 0xff, 0x0a]));
    await writing.writeAsync("latin.txt", [1, 2], false);

    assert.equal((await repository.runGitAsync(["rev-parse", ":latin.txt"])).trim(), (await repository.runGitAsync(["hash-object", "latin.txt"])).trim());
  });

  test("stages a chosen removed line alone", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");

    await writing.writeAsync("a.txt", [0], false);

    assert.equal(await writing.indexAsync(), "");
  });

  test("stages lines of the second hunk only, counting lines across hunks, and leaves a hunk with no chosen change out", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await writing.commitAsync("long.txt", numbers.join(""));
    await repository.writeAsync("long.txt", ["one\n", ...numbers.slice(1, 19), "twenty\n"].join(""));

    await writing.writeAsync("long.txt", [8, 9], false);

    assert.equal(await writing.indexAsync("long.txt"), [...numbers.slice(0, 19), "twenty\n"].join(""));
  });

  test("unstages a chosen added line, keeping an unchosen staged added line staged and an unchosen removed one removed", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");
    await repository.runGitAsync(["add", "a.txt"]);

    await writing.writeAsync("a.txt", [2], true);

    assert.deepEqual([await writing.indexAsync(), await readFile(path.join(repository.folder, "a.txt"), "utf8")], ["b\n", "b\nc\n"]);
  });

  test("unstages a chosen removed line, putting it back in the index", async () => {
    await writing.commitAsync("put.txt", "a\nb\nc\n");
    await repository.writeAsync("put.txt", "a\nc\n");
    await repository.runGitAsync(["add", "put.txt"]);

    await writing.writeAsync("put.txt", [1], true);

    assert.equal(await writing.indexAsync("put.txt"), "a\nb\nc\n");
  });

  test("keeps git's no-newline mark after a kept line and drops it after a dropped one", async () => {
    await repository.writeAsync("a.txt", "a\nb");

    await writing.writeAsync("a.txt", [1], false);
    assert.equal(await writing.indexAsync(), "a\nb");

    await repository.runGitAsync(["reset", "--quiet"]);
    await repository.writeAsync("a.txt", "x");
    await writing.writeAsync("a.txt", [0], false);
    assert.equal(await writing.indexAsync(), "");
  });

  test("keeps a file's own bytes, such as carriage returns", async () => {
    await writing.commitAsync("crlf.txt", "a\r\n");
    await repository.writeAsync("crlf.txt", "a\r\nb\r\nc\r\n");

    await writing.writeAsync("crlf.txt", [2], false);

    assert.equal(await writing.indexAsync("crlf.txt"), "a\r\nc\r\n");
  });

  test("names a path git quotes, with spaces and letters outside ASCII, as git does", async () => {
    await writing.commitAsync("é x.txt", "a\n");
    await repository.writeAsync("é x.txt", "a\nb\n");

    await writing.writeAsync("é x.txt", [1], false);

    assert.equal(await writing.indexAsync("é x.txt"), "a\nb\n");
  });

  test("refuses a file with no changes, a binary file, a renamed file and a changed mode before git applies anything", async () => {
    await assert.rejects(writing.writeAsync("a.txt", [0], false), unsupported);

    await writing.commitAsync("b.bin", "a\u0000b");
    await repository.writeAsync("b.bin", "a\u0000c");
    await assert.rejects(writing.writeAsync("b.bin", [0], false), unsupported);

    await repository.runGitAsync(["mv", "a.txt", "moved.txt"]);
    await assert.rejects(writing.writeAsync("moved.txt", [0], true), unsupported);
    await repository.runGitAsync(["mv", "moved.txt", "a.txt"]);

    await repository.writeAsync("a.txt", "b\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.runGitAsync(["update-index", "--chmod=+x", "a.txt"]);
    await assert.rejects(writing.writeAsync("a.txt", [0], true), unsupported);

    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only", "--", "b.bin"]), "");
  });

  test("refuses lines that are context or past the diff's end, with changed lines among them or not", async () => {
    await writing.commitAsync("long.txt", "1\n2\n3\n4\n");
    await repository.writeAsync("long.txt", "1\n2\n3\nfour\n");

    for (const lines of [[0, 1, 2, 9], [3, 4, 0], [3, 4, 9]])
      await assert.rejects(writing.writeAsync("long.txt", lines, false), notChosen);

    assert.equal(await writing.indexAsync("long.txt"), "1\n2\n3\n4\n");
  });

  test("fails with git's output when git can't read the diff or refuses the patch, and a held index.lock as git's own lock failure", async () => {
    await repository.writeAsync("a.txt", "b\n");
    const { folders, status } = await writing.stateAsync();
    const hunks = await writing.shownAsync("a.txt", false);
    const index: Buffer = await readFile(path.join(repository.gitFolder, "index"));
    const runAsync = async (breaks: (run: ProgramRun) => boolean): Promise<void> => {
      const breaking: ProgramRunner = new BreakingRunner(breaks);
      await new LinesWriter(breaking, new FilterOptionsReader(breaking), "a.txt", [0, 1], hunks, false).runAsync(folders, status);
    };

    await assert.rejects(runAsync(run => run.arguments.includes("diff")), failed("diff"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await assert.rejects(runAsync(run => run.input.length > 0), failed("apply"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");
    await assert.rejects(writing.writeAsync("a.txt", [0, 1], false), (error: unknown) => error instanceof IndexLockedException);

    assert.equal(await writing.indexAsync(), "a\n");
  });
});
