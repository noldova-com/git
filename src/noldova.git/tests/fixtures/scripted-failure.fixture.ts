/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

export class ScriptedFailureFixture {
  // Whether an error has these values, with what the scripted runner's failing command printed marked as the repository's.
  public static is(expected: object): (error: unknown) => boolean {
    return error => {
      assert.ok(error instanceof GitFailureException);
      assert.deepEqual(Object.fromEntries(Object.keys(expected).map(t => [t, Reflect.get(error, t)])), { ...expected });
      assert.deepEqual([error.output?.text, error.output?.source, error.output?.runs?.map(t => t.text)], ["scripted failure\n", UntrustedSource.Repository, ["scripted failure\n"]]);
      return true;
    };
  }
}
