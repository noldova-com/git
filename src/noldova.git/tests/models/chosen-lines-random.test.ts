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

  class MatchedLine {
    public readonly removed: number;
    public readonly added: number;

    public constructor(removed: number, added: number) {
      this.removed = removed;
      this.added = added;
    }
  }
  class RowLine {
    public readonly mark: string;
    public readonly text: string;
    public readonly isChosen: boolean;
    public readonly stays: boolean;

    public constructor(row: string, isChosen: boolean, own: string) {
      this.mark = row.slice(0, 1);
      this.text = row.slice(1);
      this.isChosen = isChosen;
      this.stays = row.startsWith(own) !== isChosen;
    }
  }

  // Every way to match lines that say the same in both sides' order, from the two starts on.
  const matchesOf = (removed: readonly RowLine[], added: readonly RowLine[], start: MatchedLine): readonly (readonly MatchedLine[])[] => [
    [],
    ...removed.flatMap((line, place) => added.flatMap((other, otherPlace) =>
      place >= start.removed && otherPlace >= start.added && line.text.trim() === other.text.trim()
        ? matchesOf(removed, added, new MatchedLine(place + 1, otherPlace + 1)).map(t => [new MatchedLine(place, otherPlace), ...t]) : []))
  ];
  // The block's text by one match, or null when lines chosen only in part leave a chosen one no sure place.
  const textBy = (match: readonly MatchedLine[], removed: readonly RowLine[], added: readonly RowLine[], own: string): string | null => {
    let text = "";
    let start = new MatchedLine(0, 0);
    for (const { removed: place, added: otherPlace } of [...match, new MatchedLine(removed.length, added.length)]) {
      const between = [...removed.slice(start.removed, place), ...added.slice(start.added, otherPlace)];
      const stay = between.filter(t => t.stays);
      if (stay.some(t => t.mark === own) && stay.some(t => t.mark !== own) && between.some(t => t.mark === own && t.isChosen))
        return null;
      const pair = [...removed.slice(place, place + 1), ...added.slice(otherPlace, otherPlace + 1)].filter(t => t.stays);
      text += [...stay, ...(pair.length === 2 ? pair.filter(t => t.isChosen) : pair)].map(t => t.text).join("");
      start = new MatchedLine(place + 1, otherPlace + 1);
    }
    return text;
  };
  // Every text a block can have, one for each of its longest matches.
  const textsOf = (lines: readonly RowLine[], own: string): readonly (string | null)[] => {
    const stay = lines.filter(t => t.stays);
    if (stay.every(t => t.mark === own) || stay.every(t => t.mark !== own))
      return [stay.map(t => t.text).join("")];
    const [removed, added] = [lines.filter(t => t.mark === "-"), lines.filter(t => t.mark === "+")];
    const matches = matchesOf(removed, added, new MatchedLine(0, 0));
    const longest = Math.max(...matches.map(t => t.length));
    return matches.filter(t => t.length === longest).map(t => textBy(t, removed, added, own));
  };
  // Every text the choice can have, block by block.
  const blocksOf = (rows: readonly string[], chosen: ReadonlySet<number>, staged: boolean): readonly (readonly (string | null)[])[] => {
    const own: string = staged ? "+" : "-";
    const blocks: (readonly (string | null)[])[] = [];
    let lines: RowLine[] = [];
    for (const [index, row] of [...rows, " "].entries()) {
      if (!row.startsWith(" ")) {
        lines.push(new RowLine(row, chosen.has(index), own));
        continue;
      }
      blocks.push(textsOf(lines, own), [row.slice(1)]);
      lines = [];
    }
    return blocks;
  };

  test("gives each random choice of lines the one text every longest match gives, in both directions, and refuses only what isn't sure", async () => {
    const repository = await RepositoryFixture.createAsync();
    onTestFinished(() => repository.disposeAsync());
    const random = new SeededRandom(586);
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
          const blocks = blocksOf(rows, chosen, staged);
          const isRight = Object.isNull(written) ? blocks.some(t => t.length > 1 || t.includes(null))
            : blocks.every(t => new Set(t).size === 1 && !t.includes(null)) && written === blocks.map(t => t[0]).join("");
          if (own !== (staged ? modified : original) || !isRight)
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
