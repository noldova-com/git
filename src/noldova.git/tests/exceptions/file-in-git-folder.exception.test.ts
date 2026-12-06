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

import { FileInGitFolderException } from "../../src/exceptions/file-in-git-folder.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("FileInGitFolderException", () => {
  test("carries its codes and message", () => {
    const error = new FileInGitFolderException();

    assert.equal(error.name, "FileInGitFolderException");
    assert.equal(error.message, "The file is in the repository's git folder, so the module doesn't write it. Nothing changed.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
