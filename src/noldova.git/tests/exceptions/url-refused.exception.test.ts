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

import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { UrlRefusedException } from "../../src/exceptions/url-refused.exception.ts";

describe("UrlRefusedException", () => {
  test("carries its codes and message, with no output", () => {
    const error = new UrlRefusedException();

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output], ["UrlRefusedException", "This address can't be cloned: use an https, http or ssh address, user@host:path, or a local folder.", FailureCode.Git, GitCode.UrlRefused, null]);
    assert.ok(error instanceof GitFailureException);
  });
});
