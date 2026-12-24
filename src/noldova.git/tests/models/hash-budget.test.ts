/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { HashBudget } from "../../src/models/hash-budget.ts";

describe("HashBudget", () => {
  test("gives bytes until too few are left, and a refused take uses none", () => {
    const budget = new HashBudget(10);

    assert.deepEqual([budget.take(6), budget.take(5), budget.take(4), budget.take(0), budget.take(1)], [true, false, true, true, false]);
  });
});
