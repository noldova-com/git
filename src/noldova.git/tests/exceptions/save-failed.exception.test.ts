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
import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";
import { Resources } from "../../src/resources.ts";

describe("SaveFailedException", () => {
  test("carries its code, message and cause", () => {
    const cause = Object.assign(new Error("No space left on the disk."), { code: "ENOSPC", syscall: "write" });

    const error = new SaveFailedException(cause);

    assert.ok(error instanceof GitFailureException);
    assert.deepEqual([error.name, error.code, error.gitCode, error.output, error.cause], ["SaveFailedException", FailureCode.Refused, null, null, cause]);
    assert.equal(error.message, Resources.formatSaveFailed("ENOSPC"));
  });

  test("names the code it's given, the system's code its cause has, or none", () => {
    const broken = Object.assign(new Error("The disk failed."), { code: "EIO", syscall: "write" });

    assert.deepEqual([new SaveFailedException(null, "EDQUOT"), new SaveFailedException(broken), new SaveFailedException(new Error("No code."))].map(t => t.message),
      ["EDQUOT", "EIO", null].map(t => Resources.formatSaveFailed(t)));
  });
});
