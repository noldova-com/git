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

import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("FileNotSavableException", () => {
  test("carries its codes and message", () => {
    const error = new FileNotSavableException();

    assert.equal(error.name, "FileNotSavableException");
    assert.equal(error.message, "The file is gone or isn't a regular file, so the module doesn't save it. Nothing changed.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
