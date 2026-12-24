/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { DiffLine, LineKind } from "@noldova/git.protocol";

import { WholeFileDiff } from "../../src/models/whole-file-diff.ts";

describe("WholeFileDiff", () => {
  test("keeps git's own rows beside the lines a person sees", () => {
    const rows = ["-caf\u00c3\u00a9\r\n"];
    const lines = [new DiffLine(LineKind.Removed, 1, null, "caf\u00e9\r")];
    const diff = new WholeFileDiff(rows, lines);

    assert.deepEqual([diff.rows === rows, diff.lines === lines], [true, true]);
  });
});
