/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it } from "vitest";

import { AccountSettings } from "../../../src/app/services/account-settings.ts";
import { UnhandledRejections } from "../../fixtures/unhandled-rejections.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";
import { WindowFailure } from "../../fixtures/window-failure.fixture.ts";

describe("AccountSettings", () => {
  it("opens the settings on the Git accounts, and logs settings that don't open", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("runCommandAsync", async () => null);
    AccountSettings.open(context);
    context.answer("runCommandAsync", async () => {
      throw new WindowFailure("No settings.");
    });
    AccountSettings.open(context);
    await Wait.until(() => expect(context.callsOf("log").length).toBe(1));

    expect(context.callsOf("runCommandAsync")).toEqual([["desktop.openSettings", { page: "git.accounts" }], ["desktop.openSettings", { page: "git.accounts" }]]);
    expect(context.callsOf("log")).toEqual([["The GitHub module's desktop.openSettings request failed: WindowFailure: No settings."]]);
  });

  it("doesn't hide any other error", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const rejected = UnhandledRejections.nextAsync();
    context.answer("runCommandAsync", async () => {
      throw new Error("A fault.");
    });
    AccountSettings.open(context);

    expect([String(await rejected), context.callsOf("log")]).toEqual(["Error: A fault.", []]);
  });
});
