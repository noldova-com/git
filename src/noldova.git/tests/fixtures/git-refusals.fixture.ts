/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import type { FailureCode, GitCode } from "@noldova/git.protocol";

import type { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

export class GitRefusals {
  public static of(type: abstract new (...args: never[]) => GitFailureException, code: FailureCode, gitCode: GitCode | null,
    message: string): (error: unknown) => boolean {
    return (error: unknown): boolean => {
      assert.ok(error instanceof type);
      assert.deepEqual([error.code, error.gitCode, error.message], [code, gitCode, message]);

      return true;
    };
  }

  public static coded(type: abstract new (...args: never[]) => GitFailureException, code: FailureCode): (error: unknown) => boolean {
    return (error: unknown): boolean => {
      assert.ok(error instanceof type);
      assert.equal(error.code, code);

      return true;
    };
  }
}
