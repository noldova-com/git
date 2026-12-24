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

import { NotKept } from "../../src/models/not-kept.ts";
import { KeptSecrets } from "../fixtures/fake-github.fixture.ts";

describe("NotKept", () => {
  it("passes on what Desktop says to do where the system can't protect a secret, and asks for a restart for any other reason", () => {
    const hints: string[] = Object.values(SecretFailureReason).map(t => `${t}: ${NotKept.hintOf(KeptSecrets.failure(t))}`);

    assert.deepEqual(hints, ["NotConnected: Restart the app, then try again.", "NoDevice: Restart the app, then try again.", "Unprotected: The secret call failed.",
      "Undecryptable: Restart the app, then try again."]);
  });
});
