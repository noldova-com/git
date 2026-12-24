/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { SignInWait } from "../../../src/app/models/sign-in-wait.ts";
import { SystemFixture } from "../../fixtures/system.fixture.ts";

describe("SignInWait", () => {
  it.each([
    ["Linux", "Waiting for the system's keyring", "Your sign-\u2060in is kept in the system's keyring, and it hasn't answered yet. It may be asking for your password.",
      "Waiting for the system's keyring, where your Azure DevOps sign-\u2060in is kept."],
    ["macOS", "Waiting for the macOS Keychain", "Your sign-\u2060in is kept in the macOS Keychain, and it hasn't answered yet. It may be asking for your password.",
      "Waiting for the macOS Keychain, where your Azure DevOps sign-\u2060in is kept."],
    ["Windows", "Reading your sign-\u2060in…", null, "Reading your Azure DevOps sign-\u2060in…"]
  ])("names what keeps the sign-in as %s does, and speaks of a password only where the system may ask for one", (system, label, note, row) => {
    SystemFixture.show(system);
    const wait: SignInWait = SignInWait.now();

    expect([wait.label, wait.note, wait.row, wait.detail]).toEqual([label, note, row, note ?? row]);
  });
});
