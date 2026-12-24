/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { GitVersion } from "../../src/models/git-version.ts";

describe("GitVersion", () => {
  test("is reached by itself and every later version, and by none before it", () => {
    const version = new GitVersion(2, 38);

    assert.deepEqual([version.isReachedBy(2, 38), version.isReachedBy(2, 39), version.isReachedBy(3, 0)], [true, true, true]);
    assert.deepEqual([version.isReachedBy(2, 37), version.isReachedBy(1, 99)], [false, false]);
  });
});
