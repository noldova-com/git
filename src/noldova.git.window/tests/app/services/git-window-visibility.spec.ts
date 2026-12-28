/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it } from "vitest";

import { GitWindowVisibility } from "../../../src/app/services/git-window-visibility.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { PageVisibility } from "../../fixtures/page-visibility.fixture.ts";

describe("GitWindowVisibility", () => {
  it("tells the runtime whether the window shows as it starts and at each change, until it stops", () => {
    const page: PageVisibility = new PageVisibility();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.visible": null });

    const stop: () => void = GitWindowVisibility.follow(context);
    page.set(false);
    page.set(true);
    stop();
    page.set(false);

    expect(context.callsOf("requestAsync")).toEqual([["git.visible", { visible: true }], ["git.visible", { visible: false }], ["git.visible", { visible: true }]]);
  });

  it("logs a runtime that can't be told", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.visible": GitFixtures.lost("gone") });
    const logged: Promise<void> = GitFixtures.loggedAsync(context, 1);

    GitWindowVisibility.follow(context)();
    await logged;

    expect(context.callsOf("log")).toEqual([["The Git runtime couldn't be told whether the window shows: FailedRequest: gone"]]);
  });
});
