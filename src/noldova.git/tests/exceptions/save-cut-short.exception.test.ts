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
import { SaveCutShortException } from "../../src/exceptions/save-cut-short.exception.ts";

describe("SaveCutShortException", () => {
  test("carries its code, message and cause", () => {
    const cause = new Error("No space left on the disk.");

    const error = new SaveCutShortException("/r/.git/kept/a.txt", cause);

    assert.ok(error instanceof GitFailureException);
    assert.deepEqual([error.name, error.code, error.gitCode, error.output, error.cause], ["SaveCutShortException", FailureCode.Refused, null, null, cause]);
    assert.equal(error.message,
      "The file couldn't be saved whole, and its old text couldn't be put back. The old text is in /r/.git/kept/a.txt. "
        + "Take what you need from it, then delete it.");
  });
});
