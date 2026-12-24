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

import { ReadMark } from "../../src/models/read-mark.ts";
import { SeenStatus } from "../../src/models/seen-status.ts";

describe("SeenStatus", () => {
  test("keeps the status, where the watch stood when its read began, and when the read ended", () => {
    const status = new GitStatus("main", null, null, [], false, "f1", null, null);
    const mark = new ReadMark(null, 1, 2, 40);
    const seen = new SeenStatus(status, mark, 55);

    assert.deepEqual([seen.status === status, seen.mark === mark, seen.readAt], [true, true, 55]);
  });
});
