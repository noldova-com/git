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
import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";

describe("SaveFailedException", () => {
  test("carries its code, message and cause", () => {
    const cause = new Error("No space left on the disk.");

    const error = new SaveFailedException(cause);

    assert.ok(error instanceof GitFailureException);
    assert.deepEqual([error.name, error.code, error.gitCode, error.output, error.cause], ["SaveFailedException", FailureCode.Refused, null, null, cause]);
    assert.equal(error.message, "The file couldn't be saved, so it keeps its old text. Check that the disk has room, then save again.");
  });
});
