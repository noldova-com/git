/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { describe, test } from "vitest";

import { ChosenLines } from "../../src/models/chosen-lines.ts";
import { SeededRandom } from "../fixtures/seeded-random.fixture.ts";

describe("ChosenLines in random blocks of reworked lines", () => {
  const blockCount: number = 1_500;
  const words: readonly string[] = ["a", "b", "c", "d", "e"];

  class AlikePair {
    public readonly removed: number;
    public readonly added: number;
    public readonly likeness: number;

    public constructor(removed: number, added: number, likeness: number) {
      this.removed = removed;
      this.added = added;
      this.likeness = likeness;
    }
  }

  // The share of two lines' words that both have, or 0 when it isn't over half: written apart from the rule's own package.
  // It's the whole number that defines a best match there, so two totals are the same or not.
  const likenessOf = (removed: string, added: string): number => {
    const [left, right] = [removed.split(" "), added.split(" ")];
    const shared = words.reduce((count, word) => count + Math.min(left.filter(t => t === word).length, right.filter(t => t === word).length), 0);
    const count = left.length + right.length;
    return 4 * shared > count ? Math.round(2 * shared / count * 32_607_253_879_200) : 0;
  };
  const matchesOf = (removed: readonly string[], added: readonly string[], start: AlikePair): readonly (readonly AlikePair[])[] => [
    [],
    ...removed.flatMap((line, row) => added.flatMap((other, column) => {
      const pair = new AlikePair(row, column, likenessOf(line, other));
      return row <= start.removed || column <= start.added || pair.likeness === 0 ? [] : matchesOf(removed, added, pair).map(t => [pair, ...t]);
    }))
  ];
  // Every match whose lines are the most alike together.
  const bestOf = (removed: readonly string[], added: readonly string[]): readonly (readonly AlikePair[])[] => {
    const matches = matchesOf(removed, added, new AlikePair(-1, -1, 0));
    const totalOf = (match: readonly AlikePair[]): number => match.reduce((total, t) => total + t.likeness, 0);
    const most = Math.max(...matches.map(totalOf));
    return matches.filter(t => totalOf(t) === most);
  };
  // The block's text by one match, or null where an old line is replaced beside one that stays, so the new line's place isn't sure.
  const textBy = (match: readonly AlikePair[], removed: readonly string[], added: readonly string[], chosen: ReadonlySet<number>,
    staged: boolean): string | null => {
    const ends = [...match.flatMap(t => [t, new AlikePair(t.removed + 1, t.added + 1, 0)]), new AlikePair(removed.length, added.length, 0)];
    let text = "";
    let [row, column] = [0, 0];
    for (const end of ends) {
      const rows = [...removed.keys()].filter(t => t >= row && t < end.removed);
      const columns = [...added.keys()].filter(t => t >= column && t < end.added);
      const oldOnes = rows.filter(t => chosen.has(t) === staged);
      const newOnes = columns.filter(t => chosen.has(removed.length + t) !== staged);
      if (oldOnes.length > 0 && newOnes.length > 0 && (staged ? newOnes.length < columns.length : oldOnes.length < rows.length))
        return null;
      text += [...oldOnes.map(t => removed[t]), ...newOnes.map(t => added[t])].map(t => `${t}\n`).join("");
      [row, column] = [end.removed, end.added];
    }
    return text;
  };

  test("puts a chosen line where every match as good puts it, in both directions, and refuses only what two of them put apart", () => {
    const random = new SeededRandom(599);
    const lineOf = (): string => Array.from({ length: 2 + random.below(3) }, () => words[random.below(words.length)]).join(" ");
    const wrong: string[] = [];
    let [placed, shared, refused] = [0, 0, 0];
    for (let block = 0; block < blockCount; block++) {
      const removed = Array.from({ length: 1 + random.below(4) }, lineOf);
      const added = Array.from({ length: 1 + random.below(4) }, lineOf).filter(t => !removed.includes(t));
      const rows = [...removed.map(t => `-${t}\n`), ...added.map(t => `+${t}\n`)];
      const best = bestOf(removed, added);
      for (const chosen of [...[...rows.keys()].map(t => new Set([t])), new Set([...rows.keys()].filter(() => random.below(2) === 0))]) {
        for (const staged of [false, true]) {
          const texts = new Set(best.map(t => textBy(t, removed, added, chosen, staged)));
          const [expected = null, ...others] = [...texts].filter(t => !Object.isNull(t));
          const { written } = new ChosenLines(rows, chosen, staged);
          // Where one match has no sure place for a line and all others agree, their order may be written: it's the only one any match gives.
          if (others.length > 0 ? !Object.isNull(written) : written !== expected && (texts.size === 1 || !Object.isNull(written)))
            wrong.push(JSON.stringify({ rows, chosen: [...chosen], staged, written, texts: [...texts] }));
          placed += Number(!Object.isNull(written));
          shared += Number(!Object.isNull(written) && best.length > 1);
          refused += Number(Object.isNull(written));
        }
      }
    }

    assert.deepEqual(wrong, []);
    assert.ok(placed > 1_000 && shared > 500 && refused > 500, `${placed} placed, ${shared} of them by several matches, ${refused} refused`);
  });
});
