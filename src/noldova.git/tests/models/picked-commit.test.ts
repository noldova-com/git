/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { PickedCommit } from "../../src/models/picked-commit.ts";

describe("PickedCommit", () => {
  test("keeps whether the commit is a merge, and its subject", () => {
    const commit = new PickedCommit(true, "Merge topic");

    assert.deepEqual([commit.isMerge, commit.subject], [true, "Merge topic"]);
  });
});
