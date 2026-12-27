/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, GitChangeParams, GitNames, UndoMode } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { LinesRefusedException } from "../../src/exceptions/lines-refused.exception.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { ChangeWriter } from "../../src/services/change.writer.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { ChangedLines } from "../fixtures/changed-lines.fixture.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { GeneratedFile } from "../fixtures/generated-file.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { TextChangeCase } from "../fixtures/text-change-case.fixture.ts";

describe("ChangeWriter", () => {
  class TextMark {
    public readonly name: string;
    public readonly mark: string;

    public constructor(name: string, mark: string) {
      this.name = name;
      this.mark = mark;
    }
  }

  class EndingCase {
    public readonly name: string;
    public readonly breaks: readonly string[];
    public readonly endsWithBreak: boolean;

    public constructor(breaks: readonly string[], endsWithBreak: boolean) {
      this.name = `${breaks.map(t => t === "\n" ? "LF" : "CRLF").join(" and ")}, ${endsWithBreak ? "with" : "without"} a break at the end`;
      this.breaks = breaks;
      this.endsWithBreak = endsWithBreak;
    }
  }

  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;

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
    runner = new ProgramRunner(supervisor.context);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    statuses = new StatusReader(runner, AppDatabases.none);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const changeOf = (file: string, lines: ChangedLines, original: string, modified: string): GitChangeParams =>
    new GitChangeParams(repository.folder, file, lines.originalStart, lines.originalEnd, lines.modifiedStart, lines.modifiedEnd, original, modified, "f1");
  const writerOf = (change: GitChangeParams, staged: boolean, programs: ProgramRunner = runner): ChangeWriter =>
    new ChangeWriter(programs, AppDatabases.none, new FilterOptionsReader(programs), change, staged);
  const writeAsync = async (change: GitChangeParams, staged: boolean): Promise<void> => {
    const folders = await repositories.readAsync(repository.folder);
    await writerOf(change, staged).runAsync(folders, await statuses.readAsync(folders));
  };
  const shownAsync = async (file: string, lines: ChangedLines, staged: boolean): Promise<GitChangeParams> => {
    const texts = await new FileTextsReader(runner, AppDatabases.none).readAsync(await repositories.readAsync(repository.folder), file, staged);
    return changeOf(file, lines, texts.original, texts.modified);
  };
  const indexAsync = async (file: string = "a.txt"): Promise<string> => await repository.runGitAsync(["show", `:${file}`]);
  const commitAsync = async (file: string, content: string): Promise<void> => {
    await repository.writeAsync(file, content);
    await repository.runGitAsync(["add", "--", file]);
    await repository.runGitAsync(["commit", "--quiet", "-m", `Add ${file}`]);
  };
  const failed = (command: string) => (error: unknown): boolean =>
    error instanceof GitFailedException && error.command === command && !Object.isNull(error.output) && error.output.text.length > 0;
  class InterruptedRunner extends ProgramRunner {
    private readonly isAt: (run: ProgramRun) => boolean;
    private readonly interruptAsync: () => Promise<void>;
    private interrupted: boolean = false;

    public constructor(isAt: (run: ProgramRun) => boolean, interruptAsync: () => Promise<void>) {
      super(supervisor.context);
      this.isAt = isAt;
      this.interruptAsync = interruptAsync;
    }

    public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
      if (!this.interrupted && this.isAt(run)) {
        this.interrupted = true;
        await this.interruptAsync();
      }
      return await super.runAsync(run);
    }
  }
  const refused = (message: string) => (error: unknown): boolean =>
    error instanceof LinesRefusedException && error.code === FailureCode.Refused && Object.isNull(error.gitCode) && Object.isNull(error.output) && error.message === message;
  const unsupported = refused("Lines can be staged or unstaged only in a changed text file that keeps its mode. Stage or unstage the whole file. Nothing changed.");
  const changed = (error: unknown): boolean => error instanceof FileChangedException && error.code === FailureCode.Stale;
  const filtered = refused("A filter in your Git configuration changes this file's lines as Git stores them, so one change can't be staged or unstaged alone. "
    + "Stage or unstage the whole file. Nothing changed.");
  const notFound = refused("That change isn't in the file's changes as they are now, so nothing changed. Choose it again.");

  const first: ChangedLines = new ChangedLines(0, 1, 0, 1);

  // Commits the first text, writes the second one, stages the change and then unstages all but it, giving the index after each.
  const indexesAsync = async (file: string, before: string, after: string, lines: ChangedLines): Promise<readonly string[]> => {
    await commitAsync(file, before);
    await repository.writeAsync(file, after);
    await writeAsync(await shownAsync(file, lines, false), false);
    const staged = await indexAsync(file);
    await repository.runGitAsync(["add", "--", file]);
    await writeAsync(await shownAsync(file, lines, true), true);
    return [staged, await indexAsync(file)];
  };

  test("names its method by direction, undoes the index, never refuses up front and never asks: only the person's click makes one", async () => {
    const [stage, unstage] = [false, true].map(t => writerOf(changeOf("a.txt", first, "a\n", "b\n"), t));

    stage?.refuse();

    assert.deepEqual([stage?.method, unstage?.method, stage?.undo, unstage?.undo, await stage?.requestAsync()],
      [GitNames.stageChangeMethod, GitNames.unstageChangeMethod, UndoMode.Index, UndoMode.Index, null]);
  });

  test("puts a change inside a block moved a level deeper in its place, and leaves the block's other lines as the index has them", async () => {
    const before = "top\na\nb\nc\nd\nend\n";
    const after = "top\n  a\n  x\n  y\n  c\n  d\nend\n";

    assert.deepEqual(await indexesAsync("block.txt", before, after, new ChangedLines(2, 3, 2, 4)),
      ["top\na\n  x\n  y\nc\nd\nend\n", "top\n  a\nb\n  c\n  d\nend\n"]);
    assert.equal(await readFile(path.join(repository.folder, "block.txt"), "utf8"), after);
  });

  test("puts a change that only adds lines, and one that only removes them, in its place inside such a block", async () => {
    assert.deepEqual(await indexesAsync("add.txt", "a\nb\nc\n", "  a\n  x\n  b\n  c\n", new ChangedLines(1, 1, 1, 2)), ["a\n  x\nb\nc\n", "  a\n  b\n  c\n"]);
    assert.deepEqual(await indexesAsync("remove.txt", "a\nx\nb\nc\n", "  a\n  b\n  c\n", new ChangedLines(1, 2, 1, 1)), ["a\nb\nc\n", "  a\nx\n  b\n  c\n"]);
  });

  test("puts a change whose sides differ only in spaces, and a reworked block of paired lines, in its place, and leaves the next change out", async () => {
    const [log, total] = ["log(\"sent\");\n", "const total = price * count;\nsend(total);\n"];
    const reworked = "const rate = tax(country);\nconst total = price * count * rate;\nsend(total, country);\n";

    assert.deepEqual(await indexesAsync("inside.txt", "a b\nc\nd\n", "a  b\n  c\nD\n", first), ["a  b\nc\nd\n", "a b\n  c\nD\n"]);
    assert.deepEqual(await indexesAsync("start.txt", "a\nb\nc\n", "  a\nb\nC\n", first), ["  a\nb\nc\n", "a\nb\nC\n"]);
    assert.deepEqual(await indexesAsync("paired.txt", `${total}${log}end();\n`, `${reworked}${log}finish();\n`, new ChangedLines(0, 2, 0, 3)),
      [`${reworked}${log}end();\n`, `${total}${log}finish();\n`]);
  });

  test("puts the first and the last line of a wrapper in their place, around the lines it moved a level deeper, when it comes and when it goes", async () => {
    const [bare, wrapped] = ["a\nb\nc\n", "try {\n  a\n  b\n  c\n}\n"];
    const [opened, closed] = [new ChangedLines(0, 0, 0, 1), new ChangedLines(3, 3, 4, 5)];
    const [openedAway, closedAway] = [new ChangedLines(0, 1, 0, 0), new ChangedLines(4, 5, 3, 3)];

    assert.deepEqual(await indexesAsync("wrap-first.txt", bare, wrapped, opened), ["try {\na\nb\nc\n", "  a\n  b\n  c\n}\n"]);
    assert.deepEqual(await indexesAsync("wrap-last.txt", bare, wrapped, closed), ["a\nb\nc\n}\n", "try {\n  a\n  b\n  c\n"]);
    assert.deepEqual(await indexesAsync("unwrap-first.txt", wrapped, bare, openedAway), ["  a\n  b\n  c\n}\n", "try {\na\nb\nc\n"]);
    assert.deepEqual(await indexesAsync("unwrap-last.txt", wrapped, bare, closedAway), ["try {\n  a\n  b\n  c\n", "a\nb\nc\n}\n"]);
  });

  test("puts a change in its place in a file whose line endings changed", async () => {
    await repository.runGitAsync(["config", "core.autocrlf", "false"]);

    assert.deepEqual(await indexesAsync("endings.txt", "a\nb\nc\n", "a\r\nx\r\nc\r\n", new ChangedLines(1, 2, 1, 2)), ["a\nx\r\nc\n", "a\r\nb\nc\r\n"]);
  });

  test("counts a lone carriage return as a line's end, as the diff view does", async () => {
    assert.deepEqual(await indexesAsync("return.txt", "a\rb\nc\nd\n", "a\rb\nx\nd\n", new ChangedLines(2, 3, 2, 3)), ["a\rb\nx\nd\n", "a\rb\nc\nd\n"]);
  });

  test("changes the last line, adds lines after it and removes it, with and without a break at the file's end", async () => {
    const cases: readonly TextChangeCase[] = [
      new TextChangeCase("a\nb", "a\nb\n", new ChangedLines(2, 2, 2, 3)), new TextChangeCase("a\nb\n", "a\nb", new ChangedLines(2, 3, 2, 2)),
      new TextChangeCase("a\nb", "a\nb\nc", new ChangedLines(2, 2, 2, 3)), new TextChangeCase("a\nb\nc", "a\nb", new ChangedLines(2, 3, 2, 2)),
      new TextChangeCase("a\nb", "a\nx", new ChangedLines(1, 2, 1, 2)), new TextChangeCase("a\nb\n", "a\nx", new ChangedLines(1, 3, 1, 2)),
      new TextChangeCase("a\n", "a\nb\n", new ChangedLines(1, 1, 1, 2)), new TextChangeCase("a\r\nb", "a\r\nb\r\nc", new ChangedLines(2, 2, 2, 3)),
      new TextChangeCase("a", "b\n", new ChangedLines(0, 1, 0, 2))
    ];

    for (const [index, { before, after, lines }] of cases.entries())
      assert.deepEqual(await indexesAsync(`end-${index}.txt`, before, after, lines), [after, before], JSON.stringify([before, after]));
  });

  test("stages one change of a long file and leaves its other changes out", async () => {
    const numbers: readonly string[] = Array.from({ length: 40 }, (_, index) => `${index + 1}\n`);
    const after = ["one\n", ...numbers.slice(1, 29), "thirty\n", ...numbers.slice(30)].join("");

    assert.deepEqual(await indexesAsync("long.txt", numbers.join(""), after, new ChangedLines(29, 30, 29, 30)),
      [[...numbers.slice(0, 29), "thirty\n", ...numbers.slice(30)].join(""), ["one\n", ...numbers.slice(1)].join("")]);
  });

  describe.each([new TextMark("no byte order mark", ""), new TextMark("a byte order mark", "\uFEFF")])("in a file with $name", ({ mark }) => {
    const endings: readonly (readonly string[])[] = [["\n"], ["\r\n"], ["\n", "\r\n"]];

    test.each(endings.flatMap(t => [new EndingCase(t, true), new EndingCase(t, false)]))("leaves exactly the bytes meant in the index as each change is staged "
      + "alone and then unstaged, $name", async ({ breaks, endsWithBreak }) => {
      await repository.runGitAsync(["config", "core.autocrlf", "false"]);
      const files: readonly GeneratedFile[] = GeneratedFile.shapes.map(t => new GeneratedFile(t, mark, breaks, endsWithBreak));
      for (const file of files)
        await repository.writeAsync(file.name, file.original);
      await repository.runGitAsync(["add", "."]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add the files"]);
      for (const file of files)
        await repository.writeAsync(file.name, file.modified);
      const folders = await repositories.readAsync(repository.folder);
      const status = await statuses.readAsync(folders);
      const unmarked = (text: string): string => text.slice(mark.length);

      for (const file of files)
        for (const change of file.changes) {
          const alone = file.withOnly(change);
          await writerOf(changeOf(file.name, file.linesOf(change, false), unmarked(file.original), unmarked(file.modified)), false).runAsync(folders, status);
          const staged = await indexAsync(file.name);
          await writerOf(changeOf(file.name, file.linesOf(change, true), unmarked(file.original), unmarked(alone)), true).runAsync(folders, status);

          assert.deepEqual([staged, await indexAsync(file.name)], [alone, file.original], `${file.name}, change ${change}`);
        }
    });
  });

  test("refuses as stale, in both directions, a change whose lines were counted in a text the file no longer has, though they still fit it", async () => {
    await commitAsync("moved.txt", "a\nb\nc\n");
    await repository.writeAsync("moved.txt", "p\na\nx\nc\n");
    const lines: ChangedLines = new ChangedLines(1, 2, 1, 2);
    const change: GitChangeParams = changeOf("moved.txt", lines, "a\nb\nc\n", "a\nx\nc\n");

    await assert.rejects(writeAsync(change, false), changed);
    const staged: string = await indexAsync("moved.txt");
    await repository.runGitAsync(["add", "moved.txt"]);
    await assert.rejects(writeAsync(change, true), changed);
    await assert.rejects(writeAsync(changeOf("moved.txt", lines, "a\nB\nc\n", "p\na\nx\nc\n"), true), changed);

    assert.deepEqual([staged, await indexAsync("moved.txt")], ["a\nb\nc\n", "p\na\nx\nc\n"]);
  });

  test("unstages one change of a staged rename, which stays renamed, and refuses one of the texts it no longer has as stale", async () => {
    const numbers: readonly string[] = Array.from({ length: 40 }, (_, index) => `${index + 1}\n`);
    const [before, after] = [numbers.join(""), ["one\n", ...numbers.slice(1, 29), "thirty\n", ...numbers.slice(30)].join("")];
    const kept: string = ["one\n", ...numbers.slice(1)].join("");
    await commitAsync("old.txt", before);
    await repository.runGitAsync(["mv", "old.txt", "new.txt"]);
    await repository.writeAsync("new.txt", after);
    await repository.runGitAsync(["add", "new.txt"]);
    const change: GitChangeParams = changeOf("new.txt", new ChangedLines(29, 30, 29, 30), before, after);

    await writeAsync(change, true);
    const unstaged: string = await indexAsync("new.txt");
    await assert.rejects(writeAsync(change, true), changed);

    assert.deepEqual([unstaged, await indexAsync("new.txt")], [kept, kept]);
    assert.match(await repository.runGitAsync(["diff", "--cached", "--name-status"]), /^R\d+\told\.txt\tnew\.txt\n$/u);
    assert.equal(await readFile(path.join(repository.folder, "new.txt"), "utf8"), after);
  });

  test("leaves the index as another program wrote it between the read and the patch", async () => {
    await commitAsync("raced.txt", "a\nb\nc\n");
    await repository.writeAsync("raced.txt", "a\nx\nc\n");
    const folders = await repositories.readAsync(repository.folder);
    const status = await statuses.readAsync(folders);
    const change: GitChangeParams = await shownAsync("raced.txt", new ChangedLines(1, 2, 1, 2), false);
    const racing: ProgramRunner = new InterruptedRunner(run => run.input.length > 0, async () => {
      const blob: string = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], "p\na\nb\nc\n")).trim();
      await repository.runGitAsync(["update-index", "--cacheinfo", `100644,${blob},raced.txt`]);
    });

    await assert.rejects(writerOf(change, false, racing).runAsync(folders, status), failed("apply"));

    assert.equal(await indexAsync("raced.txt"), "p\na\nb\nc\n");
  });

  test("refuses a change in a file whose lines a filter of the person's own configuration adds or drops", async () => {
    await mkdir(path.join(repository.configuration, "git"), { recursive: true });
    await repository.runGitAsync(["config", "--file", path.join(repository.configuration, "git", "config"), "filter.own.clean", "sed -e /^OUT/d"]);
    await commitAsync(".gitattributes", "*.out filter=own\n");
    await commitAsync("notes.out", "one\ntwo\nthree\n");
    await repository.writeAsync("notes.out", "OUT 1\nOUT 2\none\n2\nthree\n");

    for (const lines of [new ChangedLines(0, 0, 0, 2), new ChangedLines(1, 2, 3, 4)])
      await assert.rejects(writeAsync(await shownAsync("notes.out", lines, false), false), filtered);

    assert.equal(await indexAsync("notes.out"), "one\ntwo\nthree\n");
  });

  test("refuses a side that isn't UTF-8, which the diff view shows as no text", async () => {
    const file = path.join(repository.folder, "bytes.txt");
    await writeFile(file, Buffer.from([0xe9, 0x0a]));
    await repository.runGitAsync(["add", "bytes.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add bytes"]);
    await writeFile(file, "a\n");

    await assert.rejects(writeAsync(changeOf("bytes.txt", first, "\uFFFD\n", "a\n"), false), changed);
  });

  test("refuses a file with no changes, and a change the file doesn't hold, before git applies anything", async () => {
    await assert.rejects(writeAsync(changeOf("a.txt", first, "a\n", "a\n"), false), unsupported);
    await commitAsync("long.txt", "1\n2\n3\n");
    await repository.writeAsync("long.txt", "1\ntwo\n3\n");

    for (const lines of [new ChangedLines(8, 9, 1, 2), new ChangedLines(1, 2, 8, 9), new ChangedLines(1, 4, 1, 2), new ChangedLines(1, 2, 1, 4), first])
      await assert.rejects(writeAsync(changeOf("long.txt", lines, "1\n2\n3\n", "1\ntwo\n3\n"), false), notFound);

    assert.equal(await indexAsync("long.txt"), "1\n2\n3\n");
  });

  test("fails with git's output when git can't read the diff or refuses the patch, and a held index.lock as git's own lock failure", async () => {
    await repository.writeAsync("a.txt", "b\n");
    const folders = await repositories.readAsync(repository.folder);
    const status = await statuses.readAsync(folders);
    const change: GitChangeParams = changeOf("a.txt", first, "a\n", "b\n");
    const index: Buffer = await readFile(path.join(repository.gitFolder, "index"));
    const runAsync = async (breaks: (run: ProgramRun) => boolean): Promise<void> => {
      const breaking: ProgramRunner = new InterruptedRunner(breaks, () => writeFile(path.join(repository.gitFolder, "index"), "broken"));
      await writerOf(change, false, breaking).runAsync(folders, status);
    };

    await assert.rejects(runAsync(run => run.arguments.includes("diff")), failed("diff"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await assert.rejects(runAsync(run => run.input.length > 0), failed("apply"));
    await writeFile(path.join(repository.gitFolder, "index"), index);
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");
    await assert.rejects(writeAsync(change, false), (error: unknown) => error instanceof IndexLockedException);

    assert.equal(await indexAsync(), "a\n");
  });
});
