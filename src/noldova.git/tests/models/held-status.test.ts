/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { GitStatus } from "@noldova/git.protocol";

import { HeldStatus } from "../../src/models/held-status.ts";

describe("HeldStatus", () => {
  test("keeps the status and whether it has line counts, and takes a later time of use", () => {
    const status = new GitStatus("main", null, null, [], false, "f1", null, null);
    const held = new HeldStatus(status, true, 5);

    assert.deepEqual([held.status === status, held.counted, held.usedAt], [true, true, 5]);
    held.usedAt = 9;
    assert.equal(held.usedAt, 9);
  });
});
