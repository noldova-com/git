/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { OperationKind } from "@noldova/git.protocol";

import { OperationHead } from "../../src/models/operation-head.ts";

describe("OperationHead", () => {
  test("keeps the file that names the commit and the operation it belongs to", () => {
    const head = new OperationHead("MERGE_HEAD", OperationKind.Merge);

    assert.deepEqual([head.file, head.kind], ["MERGE_HEAD", OperationKind.Merge]);
  });
});
