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

import { type DiffHunk, type DiffLine, DiffScope, DiffScopeKind, FailureCode, GitNames, LineKind, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { LinesRefusedException } from "../../src/exceptions/lines-refused.exception.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { GeneratedFile } from "../fixtures/generated-file.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("LinesWriter", () => {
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

  const shownAsync = async (file: string, staged: boolean): Promise<readonly DiffHunk[]> => {
    const scope = new DiffScope(staged ? DiffScopeKind.Staged : DiffScopeKind.Worktree);
    return (await new DiffReader(runner).readAsync(repository.folder, scope, [file])).files.flatMap(t => t.hunks);
  };
  const isChange = (line: DiffLine): boolean => line.kind === LineKind.Added || line.kind === LineKind.Removed;
  const writeAsync = async (file: string, lines: readonly number[], staged: boolean, shown?: readonly DiffHunk[]): Promise<void> => {
    const folders = await repositories.readAsync(repository.folder);
    const hunks = shown ?? await shownAsync(file, staged);
    await new LinesWriter(runner, new FilterOptionsReader(runner), file, lines, hunks, staged).runAsync(folders, await statuses.readAsync(folders));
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
  const unclear = refused("The chosen lines have no one sure place among the lines you left out, so nothing changed. "
    + "Choose the lines they replace too, or the whole hunk.");
  const changed = (error: unknown): boolean => error instanceof FileChangedException && error.code === FailureCode.Stale;
  const same = refused("The chosen lines leave the staged text as it is, so nothing changed.");
  const notChosen = refused("Not every chosen line is an added or removed line of that file's changes, so nothing changed. Choose the lines again.");

  test("names its method by direction, undoes the index, never refuses up front and never asks: only the person's click makes one", async () => {
    const stage = new LinesWriter(runner, new FilterOptionsReader(runner), "a.txt", [0], [], false);
    const unstage = new LinesWriter(runner, new FilterOptionsReader(runner), "a.txt", [0], [], true);

    stage.refuse();

    assert.deepEqual([stage.method, unstage.method, stage.undo, unstage.undo, await stage.requestAsync()],
      [GitNames.stageLinesMethod, GitNames.unstageLinesMethod, UndoMode.Index, UndoMode.Index, null]);
  });

  test("stages a chosen added line in the place of the chosen removed one and drops an unchosen added one, leaving the working folder as it is", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");

    await writeAsync("a.txt", [0, 2], false);

    assert.deepEqual([await indexAsync(), await readFile(path.join(repository.folder, "a.txt"), "utf8")], ["c\n", "b\nc\n"]);
  });

  test("stages a last line's added or removed line break, and a line appended after a last line without one, from the pair of last lines git shows for each", async () => {
    await commitAsync("add.txt", "a\nb");
    await commitAsync("remove.txt", "a\nb\n");
    await commitAsync("append.txt", "a\nb");
    await repository.writeAsync("add.txt", "a\nb\n");
    await repository.writeAsync("remove.txt", "a\nb");
    await repository.writeAsync("append.txt", "a\nb\nc");

    await writeAsync("add.txt", [1, 3], false);
    await writeAsync("remove.txt", [1, 2], false);
    await writeAsync("append.txt", [1, 3, 4], false);

    assert.deepEqual([await indexAsync("add.txt"), await indexAsync("remove.txt"), await indexAsync("append.txt")], ["a\nb\n", "a\nb", "a\nb\nc"]);
  });

  test("stages the same last-line pairs in a file whose index keeps carriage returns", async () => {
    await commitAsync("add.txt", "a\r\nb");
    await commitAsync("remove.txt", "a\r\nb\r\n");
    await commitAsync("append.txt", "a\r\nb");
    await repository.writeAsync("add.txt", "a\r\nb\r\n");
    await repository.writeAsync("remove.txt", "a\r\nb");
    await repository.writeAsync("append.txt", "a\r\nb\r\nc");

    await writeAsync("add.txt", [1, 3], false);
    await writeAsync("remove.txt", [1, 2], false);
    await writeAsync("append.txt", [1, 3, 4], false);

    assert.deepEqual([await indexAsync("add.txt"), await indexAsync("remove.txt"), await indexAsync("append.txt")], ["a\r\nb\r\n", "a\r\nb", "a\r\nb\r\nc"]);
  });

  test("stages and unstages chosen lines of a block in its place when every line the index has of it is chosen too", async () => {
    await commitAsync("block.txt", "a\nb\nc\nd\n");
    await repository.writeAsync("block.txt", "a\nx\n  c\nd\n");

    await writeAsync("block.txt", [1, 2, 3], false);
    const staged = await indexAsync("block.txt");
    await repository.runGitAsync(["add", "block.txt"]);
    await writeAsync("block.txt", [1, 3, 4], true);

    assert.deepEqual([staged, await indexAsync("block.txt")], ["a\nx\nd\n", "a\nb\nd\n"]);
  });

  // Two files: one changes from the first text to the second, the other, already staged, the other way round. The same lines are chosen in both.
  const forthAndBackAsync = async (before: string, after: string, lines: readonly number[]): Promise<readonly number[]> => {
    await commitAsync("forth.txt", before);
    await repository.writeAsync("forth.txt", after);
    await commitAsync("back.txt", after);
    await repository.writeAsync("back.txt", before);
    await repository.runGitAsync(["add", "back.txt"]);
    const rows = (await shownAsync("back.txt", true)).flatMap(t => t.lines);
    const chosen = (await shownAsync("forth.txt", false)).flatMap(t => t.lines).filter((_, index) => lines.includes(index));
    return rows.flatMap((row, index) => chosen.some(t => t.text === row.text && t.kind !== row.kind) ? [index] : []);
  };

  test.each([
    { before: "old\na\nb\n", after: "  a\nnew\n  b\n", lines: [0, 4], written: "a\nnew\nb\n" },
    { before: "a\nb\nc\n", after: "a\nx\n  c\n", lines: [1, 3], written: "a\nx\nc\n" },
    { before: "a\nb\nc\n", after: "try {\n  a\n  b\n  c\n}\n", lines: [3], written: "try {\na\nb\nc\n" },
    { before: "a\nb\nc\n", after: "try {\n  a\n  b\n  c\n}\n", lines: [7], written: "a\nb\nc\n}\n" },
    { before: "a\nb\n", after: "x\r\na\r\nb\r\n", lines: [4], written: "a\nb\r\n" },
    { before: "a\nreturn read(x);\n", after: "a\nlog(x);\nreturn read(y);\nreturn read(z);\n", lines: [2], written: "a\nlog(x);\nreturn read(x);\n" }
  ])("puts chosen lines in their place among the lines of their block that stay, in both directions, %j", async ({ before, after, lines, written }) => {
    const back = await forthAndBackAsync(before, after, lines);

    await writeAsync("forth.txt", lines, false);
    await writeAsync("back.txt", back, true);

    assert.deepEqual([back.length, await indexAsync("forth.txt"), await indexAsync("back.txt")], [lines.length, written, written]);
  });

  test("stages a new line right after the old one that stays when only the new one is chosen, and puts the old one back right before it", async () => {
    await commitAsync("alone.txt", "a\nb\nc\n");
    await repository.writeAsync("alone.txt", "a\nx\nc\n");

    await writeAsync("alone.txt", [2], false);
    const staged = await indexAsync("alone.txt");
    await repository.runGitAsync(["add", "alone.txt"]);
    await writeAsync("alone.txt", [1], true);

    assert.deepEqual([staged, await indexAsync("alone.txt")], ["a\nb\nx\nc\n", "a\nb\nx\nc\n"]);
  });

  test.each([
    { ending: "\n", last: "\n" },
    { ending: "\r\n", last: "\r\n" },
    { ending: "\n", last: "" },
    { ending: "\r\n", last: "" }
  ])("gives the index its exact bytes back when a line staged alone is unstaged, with each line of the file in turn, %j", async ({ ending, last }) => {
    const textOf = (...lines: readonly string[]): string => lines.join(ending) + last;
    const before = textOf("start();", "return read(x, \u00E9);", "stop(a, c);", "end();");
    await commitAsync("round.txt", before);
    await repository.writeAsync("round.txt", textOf("start();", "log(x);", "return read(y, \u00E9);", "halt();", "stop(b, c);", "end();", "more();"));
    const rows = (await shownAsync("round.txt", false)).flatMap(t => t.lines);
    const results: string[] = [];

    for (const [index, row] of rows.entries()) {
      if (!isChange(row))
        continue;
      await writeAsync("round.txt", [index], false).catch((error: unknown) => {
        if (!unclear(error))
          throw error;
      });
      const staged = (await shownAsync("round.txt", true)).flatMap(t => t.lines);
      const changes = staged.flatMap((line, place) => isChange(line) ? [place] : []);
      if (changes.length > 0)
        await writeAsync("round.txt", changes, true);
      results.push(`${row.text} ${changes.length > 0 ? "staged" : "refused"} ${await indexAsync("round.txt") === before ? "back" : "changed"}`);
    }

    // A line after a last one that stays without its break is the only one with no sure place.
    assert.deepEqual([results.length, results.filter(t => !t.endsWith(" staged back"))], last === "" ? [9, ["more(); refused back"]] : [7, []]);
  });

  test("stages a new line chosen alone before the old one that stays when the file has it there, and puts that old one back there", async () => {
    await commitAsync("order.txt", "a\nreturn read(x);\n");
    await repository.writeAsync("order.txt", "a\nlog(x);\nreturn read(y);\n");

    await writeAsync("order.txt", [2], false);
    const staged = await indexAsync("order.txt");
    await repository.runGitAsync(["add", "order.txt"]);
    await writeAsync("order.txt", [1], true);

    assert.deepEqual([staged, await indexAsync("order.txt")], ["a\nlog(x);\nreturn read(x);\n", "a\nlog(x);\nreturn read(x);\nreturn read(y);\n"]);
  });

  test.each([
    { before: "a\n}\n", after: "a\n  }\n\t}\n", lines: [2] },
    { before: "b\nc\n", after: "B\nC\n", lines: [0, 2] }
  ])("writes nothing, in both directions, when a chosen line has more than one place, %j", async ({ before, after, lines }) => {
    const back = await forthAndBackAsync(before, after, lines);

    await assert.rejects(writeAsync("forth.txt", lines, false), unclear);
    await assert.rejects(writeAsync("back.txt", back, true), unclear);

    assert.deepEqual([back.length, await indexAsync("forth.txt"), await indexAsync("back.txt")], [lines.length, before, before]);
  });

  test("refuses lines that leave the staged text as it is, such as a line that only gets the byte order mark of a first one that stays", async () => {
    await commitAsync("same.txt", "\uFEFFa\nb\n");
    await repository.writeAsync("same.txt", "\uFEFFb\n");

    await assert.rejects(writeAsync("same.txt", [1, 2], false), same);

    assert.equal(await indexAsync("same.txt"), "\uFEFFa\nb\n");
  });

  test("refuses as stale lines shown before the file changed, though the same places still hold changes, and lines of a change not shown", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await commitAsync("moved.txt", numbers.join(""));
    await repository.writeAsync("moved.txt", ["one\n", ...numbers.slice(1)].join(""));
    const shown = await shownAsync("moved.txt", false);

    const rest = numbers.slice(1, 19);
    for (const after of [["uno\n", ...rest, "20\n"], ["p\n", "one\n", ...rest, "20\n"], ["one\n", ...rest, "twenty\n"], ["one\n", ...rest, "20"]]) {
      await repository.writeAsync("moved.txt", after.join(""));
      await assert.rejects(writeAsync("moved.txt", [0, 1], false, shown), changed);
    }
    await repository.writeAsync("moved.txt", ["one\n", ...numbers.slice(1)].join(""));
    await assert.rejects(writeAsync("moved.txt", [0, 1], false, [...shown, ...shown]), changed);

    assert.equal(await indexAsync("moved.txt"), numbers.join(""));
  });

  test("stages a first line of a file whose last line, far from it, has no break", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await commitAsync("cut.txt", `${numbers.join("")}end`);
    await repository.writeAsync("cut.txt", `${["one\n", ...numbers.slice(1)].join("")}end`);

    await writeAsync("cut.txt", [0, 1], false);

    assert.equal(await indexAsync("cut.txt"), `${["one\n", ...numbers.slice(1)].join("")}end`);
  });

  test("keeps the bytes of a file that isn't UTF-8", async () => {
    await repository.writeAsync("latin.txt", Buffer.from([0xe9, 0x0a, 0x62, 0x0a]));
    await repository.runGitAsync(["add", "latin.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add latin.txt"]);
    await repository.writeAsync("latin.txt", Buffer.from([0xe9, 0x0a, 0xff, 0x0a]));
    await writeAsync("latin.txt", [1, 2], false);

    assert.equal((await repository.runGitAsync(["rev-parse", ":latin.txt"])).trim(), (await repository.runGitAsync(["hash-object", "latin.txt"])).trim());
  });

  const endings: readonly (readonly string[])[] = [["\n"], ["\r\n"], ["\n", "\r\n"]];
  test.each(["", "\uFEFF"].flatMap(mark => endings.flatMap(breaks => [true, false].map(endsWithBreak => ({ mark, breaks, endsWithBreak })))))(
    "stages each change's lines alone, to the exact bytes meant, and then unstages them, %j",
    async ({ mark, breaks, endsWithBreak }) => {
      await repository.runGitAsync(["config", "core.autocrlf", "false"]);
      const files: readonly GeneratedFile[] = GeneratedFile.shapes.map(t => new GeneratedFile(t, mark, breaks, endsWithBreak));
      for (const file of files)
        await repository.writeAsync(file.name, file.original);
      await repository.runGitAsync(["add", "."]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add the files"]);
      for (const file of files)
        await repository.writeAsync(file.name, file.modified);

      const filters = new FilterOptionsReader(runner);
      const folders = await repositories.readAsync(repository.folder);
      const status = await statuses.readAsync(folders);

      for (const file of files)
        for (const change of file.changes) {
          const hunks = await shownAsync(file.name, false);
          const { originalStart, originalEnd, modifiedStart, modifiedEnd } = file.linesOf(change, false);
          // To git, a last line that comes or goes with no break at the file's end changes the line before it too,
          // and a first one in a file with a byte order mark the line after it.
          const isOneSided = originalStart === originalEnd || modifiedStart === modifiedEnd;
          const before = Number(isOneSided && change === file.changes.at(-1));
          const after = Number(isOneSided && change === 0 && mark !== "");
          const chosen = hunks.flatMap(t => t.lines).flatMap(({ kind, oldNumber, newNumber }, index) => kind !== LineKind.Context && (
            (!Object.isNull(oldNumber) && oldNumber > originalStart - before && oldNumber <= originalEnd + after)
            || (!Object.isNull(newNumber) && newNumber > modifiedStart - before && newNumber <= modifiedEnd + after)) ? [index] : []);
          await new LinesWriter(runner, filters, file.name, chosen, hunks, false).runAsync(folders, status);
          const staged = await indexAsync(file.name);
          const shown = await shownAsync(file.name, true);
          const all = shown.flatMap(t => t.lines).flatMap((t, index) => t.kind === LineKind.Added || t.kind === LineKind.Removed ? [index] : []);
          await new LinesWriter(runner, filters, file.name, all, shown, true).runAsync(folders, status);

          assert.deepEqual([staged, await indexAsync(file.name)], [file.withOnly(change), file.original], `${file.name}, change ${change}`);
        }
    });

  test("stages a chosen removed line alone", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");

    await writeAsync("a.txt", [0], false);

    assert.equal(await indexAsync(), "");
  });

  test("stages lines of the second hunk only, counting lines across hunks, and leaves a hunk with no chosen change out", async () => {
    const numbers: readonly string[] = Array.from({ length: 20 }, (_, index) => `${index + 1}\n`);
    await commitAsync("long.txt", numbers.join(""));
    await repository.writeAsync("long.txt", ["one\n", ...numbers.slice(1, 19), "twenty\n"].join(""));

    await writeAsync("long.txt", [8, 9], false);

    assert.equal(await indexAsync("long.txt"), [...numbers.slice(0, 19), "twenty\n"].join(""));
  });

  test("unstages a chosen added line, keeping an unchosen staged added line staged and an unchosen removed one removed", async () => {
    await repository.writeAsync("a.txt", "b\nc\n");
    await repository.runGitAsync(["add", "a.txt"]);

    await writeAsync("a.txt", [2], true);

    assert.deepEqual([await indexAsync(), await readFile(path.join(repository.folder, "a.txt"), "utf8")], ["b\n", "b\nc\n"]);
  });

  test("unstages a chosen removed line, putting it back in the index", async () => {
    await commitAsync("put.txt", "a\nb\nc\n");
    await repository.writeAsync("put.txt", "a\nc\n");
    await repository.runGitAsync(["add", "put.txt"]);

    await writeAsync("put.txt", [1], true);

    assert.equal(await indexAsync("put.txt"), "a\nb\nc\n");
  });

  test("keeps git's no-newline mark after a kept line and drops it after a dropped one", async () => {
    await repository.writeAsync("a.txt", "a\nb");

    await writeAsync("a.txt", [1], false);
    assert.equal(await indexAsync(), "a\nb");

    await repository.runGitAsync(["reset", "--quiet"]);
    await repository.writeAsync("a.txt", "x");
    await writeAsync("a.txt", [0], false);
    assert.equal(await indexAsync(), "");
  });

  test("keeps a file's own bytes, such as carriage returns", async () => {
    await commitAsync("crlf.txt", "a\r\n");
    await repository.writeAsync("crlf.txt", "a\r\nb\r\nc\r\n");

    await writeAsync("crlf.txt", [2], false);

    assert.equal(await indexAsync("crlf.txt"), "a\r\nc\r\n");
  });

  test("names a path git quotes, with spaces and letters outside ASCII, as git does", async () => {
    await commitAsync("é x.txt", "a\n");
    await repository.writeAsync("é x.txt", "a\nb\n");

    await writeAsync("é x.txt", [1], false);

    assert.equal(await indexAsync("é x.txt"), "a\nb\n");
  });

  test("refuses a file with no changes, a binary file, a renamed file and a changed mode before git applies anything", async () => {
    await assert.rejects(writeAsync("a.txt", [0], false), unsupported);

    await commitAsync("b.bin", "a\u0000b");
    await repository.writeAsync("b.bin", "a\u0000c");
    await assert.rejects(writeAsync("b.bin", [0], false), unsupported);

    await repository.runGitAsync(["mv", "a.txt", "moved.txt"]);
    await assert.rejects(writeAsync("moved.txt", [0], true), unsupported);
    await repository.runGitAsync(["mv", "moved.txt", "a.txt"]);

    await repository.writeAsync("a.txt", "b\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.runGitAsync(["update-index", "--chmod=+x", "a.txt"]);
    await assert.rejects(writeAsync("a.txt", [0], true), unsupported);

    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only", "--", "b.bin"]), "");
  });

  test("refuses lines that are context or past the diff's end, with changed lines among them or not", async () => {
    await commitAsync("long.txt", "1\n2\n3\n4\n");
    await repository.writeAsync("long.txt", "1\n2\n3\nfour\n");

    for (const lines of [[0, 1, 2, 9], [3, 4, 0], [3, 4, 9]])
      await assert.rejects(writeAsync("long.txt", lines, false), notChosen);

    assert.equal(await indexAsync("long.txt"), "1\n2\n3\n4\n");
  });

  test("fails with git's output when git can't read the diff or refuses the patch, and a held index.lock as git's own lock failure", async () => {
    await repository.writeAsync("a.txt", "b\n");
    const folders = await repositories.readAsync(repository.folder);
    const status = await statuses.readAsync(folders);
    const hunks = await shownAsync("a.txt", false);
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
    await assert.rejects(writeAsync("a.txt", [0, 1], false), (error: unknown) => error instanceof IndexLockedException);

    assert.equal(await indexAsync(), "a\n");
  });
});
