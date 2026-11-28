/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FailureCode, UntrustedSource } from "@noldova/git.protocol";

import { UndoSettingsKeptException } from "../../src/exceptions/undo-settings-kept.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";

describe("UndoSettingsKeptException", () => {
  test("carries its codes, message and facts", () => {
    const output = { text: "fatal: the remote said no", source: UntrustedSource.Repository };

    const error = new UndoSettingsKeptException(["feature"], output);

    assert.equal(error.name, "UndoSettingsKeptException");
    assert.equal(error.message, "The write was undone, but git kept the settings of feature; git's output says why.");
    assert.equal(error.code, FailureCode.Unavailable);
    assert.equal(error.gitCode, null);
    assert.deepEqual(error.branches, ["feature"]);
    assert.deepEqual(error.output, output);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
