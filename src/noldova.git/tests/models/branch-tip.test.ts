/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { BranchTip } from "../../src/models/branch-tip.ts";

describe("BranchTip", () => {
  test("keeps the commit and the branch's name", () => {
    const tip = new BranchTip("c1", "main");

    assert.deepEqual([tip.id, tip.name], ["c1", "main"]);
  });
});
