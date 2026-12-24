/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ReadBudget } from "../../src/models/read-budget.ts";

describe("ReadBudget", () => {
  test("starts with the bytes it's given and keeps what its reader leaves", () => {
    const budget = new ReadBudget(10);

    budget.remainingBytes -= 4;

    assert.equal(budget.remainingBytes, 6);
  });
});
