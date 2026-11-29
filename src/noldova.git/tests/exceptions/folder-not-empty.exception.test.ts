/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FailureCode, GitCode } from "@noldova/git.protocol";

import { FolderNotEmptyException } from "../../src/exceptions/folder-not-empty.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("FolderNotEmptyException", () => {
  test("carries its codes and message, with no output", () => {
    const error = new FolderNotEmptyException();

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output], ["FolderNotEmptyException", "The folder to clone into already exists and isn't empty. Choose a new folder, or an empty one.", FailureCode.Git, GitCode.FolderNotEmpty, null]);
    assert.ok(error instanceof GitFailureException);
  });
});
