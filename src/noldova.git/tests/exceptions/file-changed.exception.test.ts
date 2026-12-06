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

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("FileChangedException", () => {
  test("carries its codes and message", () => {
    const error = new FileChangedException();

    assert.equal(error.name, "FileChangedException");
    assert.equal(error.message, "The file changed on disk since it was opened; reload it to see the change. Nothing was saved.");
    assert.equal(error.code, FailureCode.Stale);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
