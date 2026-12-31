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
import { FolderTakenException } from "../../src/exceptions/folder-taken.exception.ts";

describe("FolderTakenException", () => {
  test("carries its codes, message and facts", () => {
    const error = new FolderTakenException("docs");

    assert.equal(error.name, "FolderTakenException");
    assert.equal(error.message, "Git would also take the other changes under docs, which is a folder now. Nothing was changed. Choose those changes too, or take them first.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
  });
});
