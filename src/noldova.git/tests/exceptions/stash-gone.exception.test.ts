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
import { StashGoneException } from "../../src/exceptions/stash-gone.exception.ts";

describe("StashGoneException", () => {
  test("carries its codes, message and facts", () => {
    const error = new StashGoneException();

    assert.equal(error.name, "StashGoneException");
    assert.equal(error.message, "That stash is no longer in the stash list, so nothing changed. Read the list again.");
    assert.equal(error.code, FailureCode.Stale);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
  });
});
