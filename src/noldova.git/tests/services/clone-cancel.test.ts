/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { describe, test } from "vitest";

import { CloneCancel } from "../../src/services/clone-cancel.ts";

describe("CloneCancel", () => {
  test("keeps its key and aborts its signal with a Cancelled failure that says the clone was cancelled", () => {
    const cancel = new CloneCancel("1:p");
    assert.deepEqual([cancel.key, cancel.signal.aborted], ["1:p", false]);

    cancel.cancel();

    const reason: unknown = cancel.signal.reason;
    assert.ok(reason instanceof MethodFailureException);
    assert.deepEqual([cancel.signal.aborted, reason.failure.code, reason.failure.message], [true, DesktopCode.Cancelled, "The clone was cancelled."]);
  });
});
