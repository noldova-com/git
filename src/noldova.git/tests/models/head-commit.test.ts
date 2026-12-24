/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { HeadCommit } from "../../src/models/head-commit.ts";

describe("HeadCommit", () => {
  test("keeps the branch and its commit, or none before the first one", () => {
    const [head, unborn] = [new HeadCommit("main", "c1"), new HeadCommit("main", null)];

    assert.deepEqual([head.branch, head.commit, unborn.commit], ["main", "c1", null]);
  });
});
