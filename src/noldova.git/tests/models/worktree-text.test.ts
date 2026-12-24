/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { WorktreeText } from "../../src/models/worktree-text.ts";

describe("WorktreeText", () => {
  test("tells a file without text from one that isn't there", () => {
    const [text, binary, gone] = [new WorktreeText("a\n", false), new WorktreeText(null, false), new WorktreeText(null, true)];

    assert.deepEqual([text, binary, gone].map(t => [t.text, t.missing]), [["a\n", false], [null, false], [null, true]]);
  });
});
