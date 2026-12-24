/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostSignIn, SignInFailure } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { SignInNotice } from "../../../src/app/models/sign-in-notice.ts";

describe("SignInNotice", () => {
  it("holds a failed sign-in's title and the hint on what to do next", () => {
    const notice = new SignInNotice("Azure DevOps didn't accept the token.", "Check that the token was copied whole and hasn't expired, then sign in again.");

    expect([notice.title, notice.hint]).toEqual(["Azure DevOps didn't accept the token.",
      "Check that the token was copied whole and hasn't expired, then sign in again."]);
  });

  it("says a failure's title with the sign-in's own word on what to do, or the failure's usual hint without one, and nothing without a failure", () => {
    const notices = [HostSignIn.signedOut(SignInFailure.Unkept, "Unlock the system's keyring, then restart the app."), HostSignIn.signedOut(SignInFailure.Unkept), HostSignIn.signedOut()]
      .map(t => SignInNotice.of(t));

    expect(notices).toEqual([new SignInNotice("This computer couldn't keep the sign-in.", "Unlock the system's keyring, then restart the app."),
      new SignInNotice("This computer couldn't keep the sign-in.", "Restart the app, then try again."), null]);
    expect(new SignInNotice("This computer couldn't keep the sign-in.").hint).toBeNull();
  });
});
