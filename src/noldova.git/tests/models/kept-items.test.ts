/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { KeptItems } from "../../src/models/kept-items.ts";

describe("KeptItems", () => {
  test("keeps the items and whether some were left out", () => {
    const items = ["a", "b"];
    const kept = new KeptItems(items, true);

    assert.deepEqual([kept.items === items, kept.cut], [true, true]);
  });
});
