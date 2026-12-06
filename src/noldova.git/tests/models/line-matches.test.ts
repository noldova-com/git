/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { LineMatches } from "../../src/models/line-matches.ts";
import { Resources } from "../../src/resources.ts";

describe("LineMatches", () => {
  test("keeps the new lines a shortest line diff leaves unchanged, around inserts, edits and deletions", () => {
    assert.deepEqual([
      [...LineMatches.of(["a", "b", "c"], ["a", "x", "c"])],
      [...LineMatches.of(["a", "b", "c", "d"], ["a", "c", "d", "e"])],
      [...LineMatches.of(["x"], ["y", "x"])],
      [...LineMatches.of(["a", "b"], [])],
      [...LineMatches.of([], ["a"])],
      [...LineMatches.of([], [])]
    ].map(t => t.sort((a, b) => a - b)), [[0, 2], [0, 1, 2], [1], [], [], []]);
  });

  test("keeps the lines around the edits, and past the diff's edit limit keeps the edited lines that the old text holds as often", () => {
    const count = Resources.lineDiffEdits / 2 + 1;
    const old = ["before", "inside", "twice", "twice", ...Array.from({ length: count }, (_, i) => `old ${i}`), "after"];
    const lines = ["before", ...Array.from({ length: count }, (_, i) => `new ${i}`), "twice", "inside", "twice", "twice", "after"];
    const fewerOld = old.filter(t => t !== "old 0" && t !== "old 1");
    const fewerLines = lines.filter(t => t !== "new 0" && t !== "new 1");

    assert.deepEqual([LineMatches.of(old, lines), LineMatches.of(fewerOld, fewerLines)].map(t => [...t].sort((a, b) => a - b)), [
      [0, count + 1, count + 2, count + 3, count + 5],
      [0, count, count + 1, count + 2, count + 3]
    ]);
  });
});
