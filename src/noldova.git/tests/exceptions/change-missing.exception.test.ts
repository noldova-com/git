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
import { ChangeMissingException } from "../../src/exceptions/change-missing.exception.ts";

describe("ChangeMissingException", () => {
  test("carries its codes, message and facts", () => {
    const error = new ChangeMissingException("docs");

    assert.equal(error.name, "ChangeMissingException");
    assert.equal(error.message, "The status lists nothing at docs that this can take. Nothing was changed. Read the status again.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
  });
});
