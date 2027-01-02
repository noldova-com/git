/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FailureRecord } from "../../src/models/failure-record.ts";

describe("FailureRecord", () => {
  test("keeps the command's id and whether git failed at a read", () => {
    const record = new FailureRecord("7", true);

    assert.deepEqual([record.commandId, record.isRead], ["7", true]);
  });
});
