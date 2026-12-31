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

import { DiscardNameException } from "../../src/exceptions/discard-name.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("DiscardNameException", () => {
  test("carries its codes, message and facts", () => {
    const error = new DiscardNameException("a\ufffd.txt");

    assert.equal(error.name, "DiscardNameException");
    assert.equal(error.message, "The name of a\ufffd.txt isn't UTF-8, so a checkpoint can't keep the file and an undo couldn't bring it back. Nothing was discarded. Rename the file first.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
  });
});
