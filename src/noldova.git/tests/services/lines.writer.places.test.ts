/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { type DiffLine, LineKind } from "@noldova/git.protocol";

import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { LinesWriting } from "../fixtures/lines-writing.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("LinesWriter for where chosen lines go", () => {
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

  const isChange = (line: DiffLine): boolean => line.kind === LineKind.Added || line.kind === LineKind.Removed;
  const unclear = LinesWriting.refused("The chosen lines have no one sure place among the lines you left out, so nothing changed. "
    + "Choose the lines they replace too, or the whole hunk.");

  test("stages and unstages chosen lines of a block in its place when every line the index has of it is chosen too", async () => {
    await writing.commitAsync("block.txt", "a\nb\nc\nd\n");
    await repository.writeAsync("block.txt", "a\nx\n  c\nd\n");

    await writing.writeAsync("block.txt", [1, 2, 3], false);
    const staged = await writing.indexAsync("block.txt");
    await repository.runGitAsync(["add", "block.txt"]);
    await writing.writeAsync("block.txt", [1, 3, 4], true);

    assert.deepEqual([staged, await writing.indexAsync("block.txt")], ["a\nx\nd\n", "a\nb\nd\n"]);
  });

  // Two files: one changes from the first text to the second, the other, already staged, the other way round. The same lines are chosen in both.
  const forthAndBackAsync = async (before: string, after: string, lines: readonly number[]): Promise<readonly number[]> => {
    await writing.commitAsync("forth.txt", before);
    await repository.writeAsync("forth.txt", after);
    await writing.commitAsync("back.txt", after);
    await repository.writeAsync("back.txt", before);
    await repository.runGitAsync(["add", "back.txt"]);
    const rows = (await writing.shownAsync("back.txt", true)).flatMap(t => t.lines);
    const chosen = (await writing.shownAsync("forth.txt", false)).flatMap(t => t.lines).filter((_, index) => lines.includes(index));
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

    await writing.writeAsync("forth.txt", lines, false);
    await writing.writeAsync("back.txt", back, true);

    assert.deepEqual([back.length, await writing.indexAsync("forth.txt"), await writing.indexAsync("back.txt")], [lines.length, written, written]);
  });

  test("stages a new line right after the old one that stays when only the new one is chosen, and puts the old one back right before it", async () => {
    await writing.commitAsync("alone.txt", "a\nb\nc\n");
    await repository.writeAsync("alone.txt", "a\nx\nc\n");

    await writing.writeAsync("alone.txt", [2], false);
    const staged = await writing.indexAsync("alone.txt");
    await repository.runGitAsync(["add", "alone.txt"]);
    await writing.writeAsync("alone.txt", [1], true);

    assert.deepEqual([staged, await writing.indexAsync("alone.txt")], ["a\nb\nx\nc\n", "a\nb\nx\nc\n"]);
  });

  test.each([
    { ending: "\n", last: "\n" },
    { ending: "\r\n", last: "\r\n" },
    { ending: "\n", last: "" },
    { ending: "\r\n", last: "" }
  ])("gives the index its exact bytes back when a line staged alone is unstaged, with each line of the file in turn, %j", async ({ ending, last }) => {
    const textOf = (...lines: readonly string[]): string => lines.join(ending) + last;
    const before = textOf("start();", "return read(x, \u00E9);", "stop(a, c);", "end();");
    await writing.commitAsync("round.txt", before);
    await repository.writeAsync("round.txt", textOf("start();", "log(x);", "return read(y, \u00E9);", "halt();", "stop(b, c);", "end();", "more();"));
    const shown = await writing.shownAsync("round.txt", false);
    const rows = shown.flatMap(t => t.lines);
    const results: string[] = [];

    for (const [index, row] of rows.entries()) {
      if (!isChange(row))
        continue;
      await writing.writeAsync("round.txt", [index], false, shown).catch((error: unknown) => {
        if (!unclear(error))
          throw error;
      });
      const staged = await writing.shownAsync("round.txt", true);
      const changes = staged.flatMap(t => t.lines).flatMap((line, place) => isChange(line) ? [place] : []);
      if (changes.length > 0)
        await writing.writeAsync("round.txt", changes, true, staged);
      results.push(`${row.text} ${changes.length > 0 ? "staged" : "refused"} ${await writing.indexAsync("round.txt") === before ? "back" : "changed"}`);
    }

    // A line after a last one that stays without its break is the only one with no sure place.
    assert.deepEqual([results.length, results.filter(t => !t.endsWith(" staged back"))], last === "" ? [9, ["more(); refused back"]] : [7, []]);
  });

  test("stages a new line chosen alone before the old one that stays when the file has it there, and puts that old one back there", async () => {
    await writing.commitAsync("order.txt", "a\nreturn read(x);\n");
    await repository.writeAsync("order.txt", "a\nlog(x);\nreturn read(y);\n");

    await writing.writeAsync("order.txt", [2], false);
    const staged = await writing.indexAsync("order.txt");
    await repository.runGitAsync(["add", "order.txt"]);
    await writing.writeAsync("order.txt", [1], true);

    assert.deepEqual([staged, await writing.indexAsync("order.txt")], ["a\nlog(x);\nreturn read(x);\n", "a\nlog(x);\nreturn read(x);\nreturn read(y);\n"]);
  });

  test.each([
    { before: "a\n}\n", after: "a\n  }\n\t}\n", lines: [2] },
    { before: "b\nc\n", after: "B\nC\n", lines: [0, 2] }
  ])("writes nothing, in both directions, when a chosen line has more than one place, %j", async ({ before, after, lines }) => {
    const back = await forthAndBackAsync(before, after, lines);

    await assert.rejects(writing.writeAsync("forth.txt", lines, false), unclear);
    await assert.rejects(writing.writeAsync("back.txt", back, true), unclear);

    assert.deepEqual([back.length, await writing.indexAsync("forth.txt"), await writing.indexAsync("back.txt")], [lines.length, before, before]);
  });
});
