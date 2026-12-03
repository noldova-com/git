/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FailureCode } from "@noldova/git.protocol";

import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { UndoNotPossibleException } from "../../src/exceptions/undo-not-possible.exception.ts";

describe("UndoNotPossibleException", () => {
  test("carries its codes, message and facts, or the message it is given", () => {
    const error = new UndoNotPossibleException();

    assert.equal(error.name, "UndoNotPossibleException");
    assert.equal(error.message, "This write can't be undone, so nothing was undone. To go back, change what it did yourself, such as by reverting its commit from the commit's details in History.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
    assert.equal(new UndoNotPossibleException("Another reason.").message, "Another reason.");
  });
});
