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
import { PushDestinationMovedException } from "../../src/exceptions/push-destination-moved.exception.ts";

describe("PushDestinationMovedException", () => {
  test("carries its codes and message", () => {
    const error = new PushDestinationMovedException();

    assert.equal(error.name, "PushDestinationMovedException");
    assert.equal(error.message, "The address this repository pushes to changed, so nothing was pushed. Check the remote before you push again.");
    assert.equal(error.code, FailureCode.Stale);
    assert.equal(error.gitCode, null);
    assert.equal(error.output, null);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof GitFailureException);
  });
});
