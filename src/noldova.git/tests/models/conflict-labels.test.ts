/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ConflictLabels } from "../../src/models/conflict-labels.ts";

describe("ConflictLabels", () => {
  test("keeps each side's name and its commit, or none", () => {
    const known = new ConflictLabels("main", "topic", "c1", "c2");
    const unknown = new ConflictLabels("main", "topic", null, null);

    assert.deepEqual([known.ours, known.theirs, known.oursCommit, known.theirsCommit], ["main", "topic", "c1", "c2"]);
    assert.deepEqual([unknown.oursCommit, unknown.theirsCommit], [null, null]);
  });
});
