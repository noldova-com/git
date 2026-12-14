/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { LineAlignment } from "../../src/models/line-alignment.ts";

describe("LineAlignment", () => {
  // The groups that hold a line, each as its kind, its removed lines and its added ones.
  const groupsOf = (removed: readonly string[], added: readonly string[]): readonly string[] => new LineAlignment(removed, added).groups
    .filter(t => t.removedEnd > t.removedStart || t.addedEnd > t.addedStart)
    .map(t => `${t.kind} ${removed.slice(t.removedStart, t.removedEnd).join("")}|${added.slice(t.addedStart, t.addedEnd).join("")}`);

  test("pairs the lines that say the same in the longest match, in both sides' order, with what changed between them", () => {
    assert.deepEqual(groupsOf(["a", "b", "c", "d"], ["x", "a", "y", "c", "d", "z"]),
      ["Change |x", "Pair a|a", "Change b|y", "Pair c|c", "Pair d|d", "Change |z"]);
    assert.deepEqual([groupsOf(["a"], ["b"]), groupsOf([], ["b"]), groupsOf(["a"], []), groupsOf([], [])], [["Change a|b"], ["Change |b"], ["Change a|"], []]);
  });

  test("leaves unclear only the lines that can be matched in more than one way", () => {
    assert.deepEqual([groupsOf(["}"], ["}", "}"]), groupsOf(["a", "b"], ["b", "a"])], [["Unclear }|}}"], ["Unclear ab|ba"]]);
    assert.deepEqual(groupsOf(["o", "a", "}", "b", "p"], ["a", "}", "}", "b", "q"]), ["Change o|", "Pair a|a", "Unclear }|}}", "Pair b|b", "Change p|q"]);
  });

  test("leaves a block too long to match unclear", () => {
    const lines = Array.from({ length: 4_001 }, (_, index) => `${index}`);

    assert.deepEqual(new LineAlignment(lines, lines).groups.map(t => `${t.kind} ${t.removedEnd} ${t.addedEnd}`), ["Unclear 4001 4001"]);
    assert.equal(new LineAlignment(lines.slice(0, 100), lines).groups.filter(t => t.kind === "Pair").length, 100);
  });
});
