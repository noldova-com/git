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
import { NameSharedException } from "../../src/exceptions/name-shared.exception.ts";

describe("NameSharedException", () => {
  test("carries its codes, message and facts", () => {
    const error = new NameSharedException("a\ufffd.txt");

    assert.equal(error.name, "NameSharedException");
    assert.equal(error.message, "More than one changed file or folder may be shown as a\ufffd.txt, since a name isn't UTF-8, so Git can't tell which one is meant. Nothing was changed. Rename one of them first.");
    assert.equal(error.code, FailureCode.Refused);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.ok(error instanceof GitFailureException);
  });
});
