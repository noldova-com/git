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

import { CommitMessageTooLongException } from "../../src/exceptions/commit-message-too-long.exception.ts";

describe("CommitMessageTooLongException", () => {
  test("says a message is too large to read whole, with no output of git's", () => {
    const error = new CommitMessageTooLongException();

    assert.deepEqual([error.name, error.message, error.code, error.gitCode, error.output],
      ["CommitMessageTooLongException", "The commit's message is longer than 1 MiB, so it can't be read whole.", FailureCode.TooLarge, null, null]);
  });
});
