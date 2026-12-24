/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { SecretFailureReason } from "@noldova/desktop.protocol";
import { describe, it } from "vitest";

import { GitHubException } from "../../src/exceptions/github.exception.ts";
import { SignInNotKeptException } from "../../src/exceptions/sign-in-not-kept.exception.ts";
import { KeptSecrets } from "../fixtures/fake-github.fixture.ts";

describe("SignInNotKeptException", () => {
  it("says the token couldn't be kept and keeps the secrets' failure as its cause and what to do about it as its hint", () => {
    const cause = KeptSecrets.failure(SecretFailureReason.Unprotected);

    const failure = new SignInNotKeptException(cause);

    assert.ok(failure instanceof GitHubException);
    assert.equal(failure.name, "SignInNotKeptException");
    assert.equal(failure.message, "The GitHub token couldn't be kept in this computer's secrets.");
    assert.deepEqual([failure.cause, failure.hint], [cause, "The secret call failed."]);
  });
});
