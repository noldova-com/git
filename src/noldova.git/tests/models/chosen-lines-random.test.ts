/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { describe, onTestFinished, test } from "vitest";

import { ChosenLines } from "../../src/models/chosen-lines.ts";
import { FilePart } from "../fixtures/file-part.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { SeededRandom } from "../fixtures/seeded-random.fixture.ts";

describe("ChosenLines on git's own diffs", () => {
  const fileCount: number = 500;
  const choicesPerFile: number = 10;
  const words: readonly string[] = ["a\n", "  a\n", "a\r\n", "b\n", "  b\n", "new\n", "old\n", "}\n"];

  // Every text that has the lines of both sides, each side's in its own order.
  const ordersOf = (kept: readonly string[], added: readonly string[]): ReadonlySet<string> => {
    if (kept.length === 0 || added.length === 0)
      return new Set([[...kept, ...added].join("")]);
    return new Set([
      ...[...ordersOf(kept.slice(1), added)].map(t => kept.slice(0, 1).join("") + t),
      ...[...ordersOf(kept, added.slice(1))].map(t => added.slice(0, 1).join("") + t)
    ]);
  };
  // The text of the rows with the chosen ones staged or unstaged, or null when git's rows allow more than one.
  const onlyTextOf = (rows: readonly string[], chosen: ReadonlySet<number>, staged: boolean): string | null => {
    const own: string = staged ? "+" : "-";
    let kept: string[] = [];
    let added: string[] = [];
    let text: string = "";
    for (const [index, row] of [...rows, " "].entries()) {
      if (!row.startsWith(" ")) {
        if (row.startsWith(own) !== chosen.has(index))
          (row.startsWith(own) ? kept : added).push(row.slice(1));
        continue;
      }
      const orders = ordersOf(kept, added);
      if (orders.size > 1)
        return null;
      text += [...orders].join("") + row.slice(1);
      kept = [];
      added = [];
    }
    return text;
  };

  test("gives the one text git's rows allow for each random choice of lines, in both directions, and none when they allow more", async () => {
    const repository = await RepositoryFixture.createAsync();
    onTestFinished(() => repository.disposeAsync());
    const random = new SeededRandom(583);
    const textOf = (): string => Array.from({ length: 1 + random.below(6) }, () => words[random.below(words.length)]).join("");
    const files = Array.from({ length: fileCount }, () => new FilePart(textOf(), textOf()));
    for (const [index, { original }] of files.entries())
      await repository.writeAsync(`${index}.txt`, original);
    await repository.runGitAsync(["add", "."]);
    for (const [index, { modified }] of files.entries())
      await repository.writeAsync(`${index}.txt`, modified);
    const diff = await repository.runGitAsync(["diff", "--unified=100"]);

    const wrong: string[] = [];
    let [placed, refused] = [0, 0];
    for (const [index, { original, modified }] of files.entries()) {
      const [, after = ""] = diff.split(`\n+++ b/${index}.txt\n`);
      const [, ...rows] = (after.split("\ndiff --git ")[0] ?? "").split(/(?<=\n)/v).map(t => t.endsWith("\n") ? t : `${t}\n`);
      for (let choice = 0; choice < choicesPerFile && rows.length > 0; choice++) {
        const chosen = new Set(rows.flatMap((row, place) => !row.startsWith(" ") && random.below(2) === 0 ? [place] : []));
        for (const staged of [false, true]) {
          const { index: own, written } = new ChosenLines(rows, chosen, staged);
          if (own !== (staged ? modified : original) || written !== onlyTextOf(rows, chosen, staged))
            wrong.push(JSON.stringify({ rows, chosen: [...chosen], staged, written }));
          placed += Number(!Object.isNull(written));
          refused += Number(Object.isNull(written));
        }
      }
    }

    assert.deepEqual(wrong, []);
    assert.ok(placed > 1_000 && refused > 1_000, `${placed} placed, ${refused} refused`);
  });
});
