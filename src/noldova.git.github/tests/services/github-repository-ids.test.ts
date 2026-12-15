/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubRepositoryIds } from "../../src/services/github-repository-ids.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;

describe("GitHubRepositoryIds", () => {
  it("reads a github.com repository's id with the account that reads it, as text", async () => {
    const github: FakeGitHub = new FakeGitHub();
    github.answer(FakeGitHub.json({ id: 1296269, full_name: "octocat/Hello-World" }));

    const id: string | null = await new GitHubRepositoryIds(new GitHubApi(github.fetch), new FakeToken()).idOfAsync("octocat/Hello-World", signal);

    assert.deepEqual([id, github.urls()], ["1296269", ["https://api.github.com/repos/octocat/Hello-World"]]);
  });

  it("has no id for a path that isn't a repository's, without a sign-in, or for a repository the host doesn't show", async () => {
    const github: FakeGitHub = new FakeGitHub();
    github.answer(FakeGitHub.json({ message: "Not Found" }, 404));
    const ids: GitHubRepositoryIds = new GitHubRepositoryIds(new GitHubApi(github.fetch), new FakeToken());

    const answers: (string | null)[] = [await ids.idOfAsync("octocat", signal), await new GitHubRepositoryIds(new GitHubApi(github.fetch), new FakeToken(null))
      .idOfAsync("octocat/hello-world", signal), await ids.idOfAsync("octocat/gone", signal)];

    assert.deepEqual([answers, github.urls()], [[null, null, null], ["https://api.github.com/repos/octocat/gone"]]);
  });

  it("fails on an answer without a numeric id", async () => {
    const github: FakeGitHub = new FakeGitHub();
    github.answer(FakeGitHub.json({ id: "1296269" }));

    await assert.rejects(new GitHubRepositoryIds(new GitHubApi(github.fetch), new FakeToken()).idOfAsync("octocat/hello-world", signal));
  });
});
