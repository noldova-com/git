/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CommandRun, NotificationAction, QualifiedName } from "@noldova/desktop.protocol";
import { FailureCode } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitShownFailure } from "../../../src/app/services/git-shown-failure.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitShownFailure", () => {
  it("offers Show details, which opens the command log at the failed command, for a failure git printed something for", () => {
    const failure: GitShownFailure = GitShownFailure.of(GitFixtures.failure(FailureCode.Git, null, "The commit failed.", null, "c1"), "/work/site");

    expect(failure.message).toBe("The commit failed.");
    expect(failure.actions).toEqual([new NotificationAction("Show details", new CommandRun(QualifiedName.parse("git.openCommandLog"), { folder: "/work/site", commandId: "c1" }))]);
  });

  it("offers nothing without a failed command or without a folder", () => {
    const withCommand: Error = GitFixtures.failure(FailureCode.Git, null, "The commit failed.", null, "c1");

    expect([GitShownFailure.of(GitFixtures.failure(FailureCode.Git), "/work/site").actions, GitShownFailure.of(withCommand, null).actions]).toEqual([[], []]);
  });

  it("says another error's message, and a thrown value as text", () => {
    expect([GitShownFailure.of(new Error("The page is gone."), null).message, GitShownFailure.messageOf("odd")]).toEqual(["The page is gone.", "odd"]);
  });

  it("keeps the command under another message", () => {
    const failure: Error = GitFixtures.failure(FailureCode.Git, null, "The push failed.", null, "c1");
    const shown: readonly GitShownFailure[] = [GitShownFailure.of(failure, "/work/site", "site failed."), GitShownFailure.of(failure, "/work/site").withMessage("site failed.")];

    expect(shown.map(t => [t.message, t.folder, t.commandId])).toEqual([["site failed.", "/work/site", "c1"], ["site failed.", "/work/site", "c1"]]);
  });
});
