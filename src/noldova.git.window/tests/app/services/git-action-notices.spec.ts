/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { NotificationHandle } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it } from "vitest";

import { GitActionNotices } from "../../../src/app/services/git-action-notices.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitActionNotices", () => {
  it("posts a failure as an error, a warning as a warning and an end as a success, each under its own kind of the module", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    const notices: GitActionNotices = new GitActionNotices(context, "git");

    await notices.failAsync("Push", "The host refused the push.");
    await notices.warnAsync("Pull", "The pull request isn't merged yet.");
    await notices.succeedAsync("Fetch", null);

    expect(context.callsOf("postNotificationAsync")).toEqual([
      [GitFixtures.failedNotice("Push", "The host refused the push.")],
      [new NotificationPost(QualifiedName.parse("git.actionWarning"), null, "Pull", "The pull request isn't merged yet.", NotificationSeverity.Warning, null, [], null)],
      [new NotificationPost(QualifiedName.parse("git.actionDone"), null, "Fetch", null, NotificationSeverity.Success, null, [], null)]
    ]);
  });
});
