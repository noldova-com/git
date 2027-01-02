/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitRemote, type GitStatus, RemoteTransport, StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitPushLabel } from "../../../src/app/models/git-push-label.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitPushLabel", () => {
  const remote: GitRemote = new GitRemote("origin", "github.com", "example-owner/git", RemoteTransport.Https);
  const ahead = (name: string, count: number, gone: boolean = false): StatusUpstream => new StatusUpstream(name, count, 0, gone);

  it.each<[string, GitStatus | null, string]>([
    ["the commits and the branch they go to", GitFixtures.status([], ahead("origin/main", 2), { remote }), "Push 2 commits to origin/main"],
    ["one commit as one", GitFixtures.status([], ahead("origin/main", 1), { remote }), "Push 1 commit to origin/main"],
    ["only the branch with nothing ahead", GitFixtures.status([], ahead("origin/main", 0), { remote }), "Push to origin/main"],
    ["why an upstream of another name gets nothing", GitFixtures.status([], ahead("origin/trunk", 2), { remote }), "Push 2 won't run: main tracks origin/trunk, a branch of another name"],
    ["no place for an upstream that isn't on the branch's remote", GitFixtures.status([], ahead("main", 2), { remote }), "Push 2"],
    ["no place for an upstream that is gone", GitFixtures.status([], ahead("origin/main", 0, true), { remote }), "Push"],
    ["no place without a remote", GitFixtures.status([], ahead("origin/main", 2)), "Push 2"],
    ["no place on a detached HEAD", GitFixtures.status([], ahead("origin/main", 2), { branch: null, remote }), "Push 2"],
    ["no place without an upstream", GitFixtures.status([], null, { remote }), "Push"],
    ["no place before the status is read", null, "Push"]
  ])("names %s", (_name, status, expected) => {
    expect(GitPushLabel.of(status)).toBe(expected);
  });
});
