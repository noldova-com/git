/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { NameMatching } from "../../src/models/name-matching.ts";

describe("NameMatching", () => {
  const decomposed = "Café.txt".normalize("NFD");
  const composed = "Café.txt".normalize("NFC");
  const lowerComposed = "café.txt".normalize("NFC");

  test("keys a name as it is when names keep case and composition", () => {
    const matching = new NameMatching(false, false);

    assert.deepEqual([matching.keyOf(decomposed), matching.keyOf(composed)], [decomposed, composed]);
  });

  test("keys a name by its composed form when git precomposes names, keeping case", () => {
    const matching = new NameMatching(false, true);

    assert.deepEqual([matching.keyOf(decomposed), matching.keyOf(composed)], [composed, composed]);
  });

  test("keys a name in lower case when names ignore case, keeping composition", () => {
    const matching = new NameMatching(true, false);

    assert.deepEqual([matching.keyOf(decomposed), matching.keyOf(composed)], [decomposed.toLowerCase(), lowerComposed]);
  });

  test("keys a name composed and in lower case when names do both", () => {
    const matching = new NameMatching(true, true);

    assert.deepEqual([matching.keyOf(decomposed), matching.keyOf(composed)], [lowerComposed, lowerComposed]);
  });
});
