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
import { HostUnreachableException } from "../../src/exceptions/host-unreachable.exception.ts";
import { UntrustedText } from "../../src/models/untrusted-text.ts";

describe("HostUnreachableException", () => {
  test("carries its codes and message, with git's output as untrusted text", () => {
    const output = new UntrustedText("fatal: unable to access 'https://host.example/a.git/': Could not resolve host: host.example\n", UntrustedSource.Repository);
    const error = new HostUnreachableException(output);

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output], ["HostUnreachableException", "Git couldn't reach the repository's host. Check the address and your connection.", FailureCode.Git, GitCode.HostUnreachable, output]);
    assert.ok(error instanceof GitFailureException);
  });
});
