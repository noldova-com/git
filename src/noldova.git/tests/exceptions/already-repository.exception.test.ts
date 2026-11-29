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

import { AlreadyRepositoryException } from "../../src/exceptions/already-repository.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("AlreadyRepositoryException", () => {
  test("carries its codes and message, with no output", () => {
    const error = new AlreadyRepositoryException();

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output], ["AlreadyRepositoryException", "This folder is already inside a Git repository, so nothing ran.", FailureCode.Git, GitCode.AlreadyRepository, null]);
    assert.ok(error instanceof GitFailureException);
  });
});
