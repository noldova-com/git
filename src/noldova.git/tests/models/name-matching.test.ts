/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { StoredNameUnmatchedException } from "../../src/exceptions/stored-name-unmatched.exception.ts";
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

  test("takes the stored name git gives exactly, else the one stored name that matches it, else none", () => {
    const matching = new NameMatching(true, true);

    assert.deepEqual([matching.storedOf([composed, decomposed], composed, "x/Café.txt"), matching.storedOf(["other.txt", decomposed], lowerComposed, "x/café.txt"),
      matching.storedOf(["other.txt"], lowerComposed, "x/café.txt")], [composed, decomposed, null]);
  });

  test("refuses a name two stored names match, naming the whole path", () => {
    const matching = new NameMatching(true, true);

    assert.throws(() => matching.storedOf([composed, decomposed], lowerComposed, "x/café.txt"), (error: unknown) => error instanceof StoredNameUnmatchedException
      && error.message.startsWith("x/café.txt isn't stored in the folder under one name that matches it"));
  });
});
