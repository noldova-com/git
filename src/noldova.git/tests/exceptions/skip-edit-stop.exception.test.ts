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
import { SkipEditStopException } from "../../src/exceptions/skip-edit-stop.exception.ts";

describe("SkipEditStopException", () => {
  test("carries its codes and message", () => {
    const error = new SkipEditStopException();

    assert.equal(error.name, "SkipEditStopException");
    assert.equal(error.message, "A rebase stopped to edit a commit has already made it, so there is nothing to skip. Continue the rebase, or abort it.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
