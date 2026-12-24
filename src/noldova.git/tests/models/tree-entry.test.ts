/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { TreeEntry } from "../../src/models/tree-entry.ts";

describe("TreeEntry", () => {
  test("keeps the entry's mode and its object", () => {
    const entry = new TreeEntry("100644", "b1");

    assert.deepEqual([entry.mode, entry.id], ["100644", "b1"]);
  });
});
