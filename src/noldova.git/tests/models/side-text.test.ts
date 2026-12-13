/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { SideText } from "../../src/models/side-text.ts";

describe("SideText", () => {
  test("splits at every kind of line break, with an empty last line after a final one", () => {
    const side = new SideText("a\r\nb\rc\n");

    assert.deepEqual([side.text, side.lineCount], ["a\r\nb\rc\n", 4]);
    assert.deepEqual([0, 1, 2, 3, 4].map(t => [side.startOf(t), side.endOf(t)]), [[0, 1], [3, 4], [5, 6], [7, 7], [7, 7]]);
  });

  test("holds one empty line for an empty text", () => {
    const side = new SideText("");

    assert.deepEqual([side.lineCount, side.startOf(0), side.endOf(0)], [1, 0, 0]);
  });
});
