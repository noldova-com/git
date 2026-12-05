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
import { GitStoppingException } from "../../src/exceptions/git-stopping.exception.ts";

describe("GitStoppingException", () => {
  test("carries its codes and message", () => {
    const error = new GitStoppingException();

    assert.equal(error.name, "GitStoppingException");
    assert.equal(error.message, "Git is stopping, so nothing was changed.");
    assert.equal(error.code, FailureCode.Unavailable);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
