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

  test("keeps no line once the texts differ by more edits than the limit", () => {
    const count = Resources.lineDiffEdits / 2 + 1;
    const old = [...Array.from({ length: count }, (_, i) => `old ${i}`), "same"];
    const lines = [...Array.from({ length: count }, (_, i) => `new ${i}`), "same"];

    assert.deepEqual([LineMatches.of(old, lines).size, LineMatches.of(old.slice(1), lines.slice(1)).size], [0, 1]);
  });
});
