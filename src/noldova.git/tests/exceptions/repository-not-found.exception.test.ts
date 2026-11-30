/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FailureCode, GitCode, UntrustedSource } from "@noldova/git.protocol";

import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { RepositoryNotFoundException } from "../../src/exceptions/repository-not-found.exception.ts";
import { UntrustedText } from "../../src/models/untrusted-text.ts";

describe("RepositoryNotFoundException", () => {
  test("carries its codes and message, with git's output as untrusted text", () => {
    const output = new UntrustedText("fatal: repository 'https://host.example/a.git/' not found\n", UntrustedSource.Repository);
    const error = new RepositoryNotFoundException(output);

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output], ["RepositoryNotFoundException", "The host answered that the repository doesn't exist, which is also its answer when your Git credentials can't read it. Check the address and your access.", FailureCode.Git, GitCode.RepositoryNotFound, output]);
    assert.ok(error instanceof GitFailureException);
  });
});
