/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { WriteCheckpoint } from "../../src/models/write-checkpoint.ts";

describe("WriteCheckpoint", () => {
  test("keeps the checkpoint and its paths, and what a stash's apply left in each, or null for any other write", () => {
    const applied = new Map([["a.txt", "b1"], ["gone.txt", null]]);
    const [stash, other] = [new WriteCheckpoint("c1", ["a.txt", "gone.txt"], applied), new WriteCheckpoint("c2", ["a.txt"])];

    assert.deepEqual([stash.id, stash.paths, stash.applied === applied], ["c1", ["a.txt", "gone.txt"], true]);
    assert.deepEqual([other.id, other.paths, other.applied], ["c2", ["a.txt"], null]);
  });
});
