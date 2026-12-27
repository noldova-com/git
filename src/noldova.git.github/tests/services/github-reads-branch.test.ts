/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostActivityReference, HostBranch, HostPerson, HostPullRequestHead, HostReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubReads } from "../../src/services/github-reads.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const written = "2026-11-01T10:00:00Z";
const user = { login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/583231", html_url: "https://github.com/octocat" };
const png: Uint8Array<ArrayBuffer> = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const avatar = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
const api = "https://api.github.com/repos/octocat/hello-world";
const pull = { number: 7, title: "Greet by name", html_url: "https://github.com/octocat/hello-world/pull/7",
  head: { ref: "feature/greeting", sha, repo: { full_name: "octocat/hello-world" } }, base: { ref: "main", repo: { full_name: "octocat/hello-world" } } };

function branchOf(name: string, author: typeof user | null = null, message: string = "Greet by name\n\nIt said hello to no one."): object {
  return { name, commit: { sha, author, commit: { message, author: { name: "The Octocat", date: written } } } };
}

function referenceOf(name: string, place: string | null = null): HostActivityReference {
  return new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch, name, undefined, place);
}

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly reads: GitHubReads;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.reads = new GitHubReads(new GitHubApi(this.github.fetch), this.signIn, new GitHubAvatars(this.github.fetch, new FakeModuleLog()), new FakeModuleLog());
  }
}

describe("GitHubReads, branches", () => {
  it("reads a branch with slashes in its name: its page, its latest commit with its author, and its open pull request", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json(branchOf("feature/greeting", user)), FakeGitHub.json([pull]),
      new Response(new Blob([png]), { status: 200, headers: { "Content-Type": "image/png" } }));

    const read: HostBranch | null = await rig.reads.readBranchAsync(referenceOf("feature/greeting"), signal);

    assert.deepEqual(read, new HostBranch(referenceOf("feature/greeting"), "https://github.com/octocat/hello-world/tree/feature/greeting", sha, "Greet by name",
      new HostPerson("octocat", avatar, "https://github.com/octocat"), Date.parse(written), new HostPullRequestHead(
        new HostReference("git-github", "octocat", "hello-world", 7), "Greet by name", pull.html_url, "feature/greeting", "main", undefined, sha)));
    assert.deepEqual(rig.github.urls(), [`${api}/branches/feature/greeting`, `${api}/pulls?head=octocat%3Afeature%2Fgreeting&state=open&per_page=100`,
      "https://avatars.githubusercontent.com/u/583231?s=64"]);
  });

  it("reads a branch without a pull request, by the name its commit carries, with every sign of its own name encoded", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json(branchOf("fix/#7&%2e", null, "")), FakeGitHub.json([]), FakeGitHub.json(branchOf("main")),
      FakeGitHub.json({}, 404));

    const odd: HostBranch | null = await rig.reads.readBranchAsync(referenceOf("fix/#7&%2e"), signal);
    const main: HostBranch | null = await rig.reads.readBranchAsync(referenceOf("main"), signal);

    assert.deepEqual([odd?.title, odd?.author, odd?.pullRequest, odd?.url, main?.pullRequest], ["", new HostPerson("The Octocat", null, null), null,
      "https://github.com/octocat/hello-world/tree/fix/%237%26%252e", null]);
    assert.deepEqual(rig.github.urls(), [`${api}/branches/fix/%237%26%252e`, `${api}/pulls?head=octocat%3Afix%2F%237%26%252e&state=open&per_page=100`,
      `${api}/branches/main`, `${api}/pulls?head=octocat%3Amain&state=open&per_page=100`]);
  });

  it("names the branch's own newest pull request, not one from a branch of the same name in the organization's fork, a deleted one included", async () => {
    const rig = new Rig();
    const fork = { ...pull, number: 9, head: { ...pull.head, repo: { full_name: "octocat/hello-fork" } } };
    const deleted = { ...pull, number: 8, head: { ...pull.head, repo: null } };
    const older = { ...pull, number: 6 };
    rig.github.answer(FakeGitHub.json(branchOf("feature/greeting")), FakeGitHub.json([fork, deleted, pull, older]));
    const forked = new Rig();
    forked.github.answer(FakeGitHub.json(branchOf("feature/greeting")), FakeGitHub.json([fork, deleted]));

    const own: HostBranch | null = await rig.reads.readBranchAsync(referenceOf("feature/greeting"), signal);
    const none: HostBranch | null = await forked.reads.readBranchAsync(referenceOf("feature/greeting"), signal);

    assert.deepEqual([own?.pullRequest?.reference.number, own?.pullRequest?.headBranch, none?.commit, none?.pullRequest], [7, "feature/greeting", sha, null]);
  });

  it("answers null, with one request, for a name GitHub has no branch of and for a branch GitHub answers under a new or differently written name", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({}, 404), FakeGitHub.json(branchOf("feature/hello")), FakeGitHub.json(branchOf("main")));

    const answers = [await rig.reads.readBranchAsync(referenceOf("main/src"), signal), await rig.reads.readBranchAsync(referenceOf("feature/greeting"), signal),
      await rig.reads.readBranchAsync(referenceOf("Main"), signal)];

    assert.deepEqual([answers, rig.github.requests.length], [[null, null, null], 3]);
  });

  it("answers null without asking GitHub when signed out or for another host, and null when the sign-in ends while it reads", async () => {
    const signedOut = new Rig(null);
    const rig = new Rig();
    const release = rig.github.hold();
    rig.github.answer(FakeGitHub.json([]));

    const none = [await signedOut.reads.readBranchAsync(referenceOf("main"), signal),
      await rig.reads.readBranchAsync(new HostActivityReference("git-gitlab", "octocat", "hello-world", ReferenceKind.Branch, "main"), signal)];
    const asked = [signedOut.github.requests.length, rig.github.requests.length];
    const reading: Promise<HostBranch | null> = rig.reads.readBranchAsync(referenceOf("main"), signal);
    await rig.github.askedAsync(1);
    rig.signIn.signOut("gho_token");
    release(FakeGitHub.json(branchOf("main")));

    assert.deepEqual([none, asked, await reading], [[null, null], [0, 0], null]);
  });

  it("tells the sign-in when GitHub refuses its token, and fails a branch it can't read as Unavailable", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ message: "Bad credentials" }, 401), FakeGitHub.json({ name: "b" }), FakeGitHub.json({}),
      FakeGitHub.json(branchOf("d")), FakeGitHub.json([{ number: 7 }]));

    const failures: (string | null)[] = [];
    for (const name of ["a", "b", "c", "d"])
      failures.push(await rig.reads.readBranchAsync(referenceOf(name), signal)
        .then(() => null, (error: unknown) => error instanceof MethodFailureException ? error.failure.code : null));

    assert.deepEqual([failures, rig.signIn.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable],
      ["gho_token"]]);
  });

  it("sends a branch's name as one part of the path when it's asked for as a run or a commit", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({}, 404), FakeGitHub.json({}, 404), FakeGitHub.json({}, 404));

    await rig.reads.readRunAsync(referenceOf("%2e%2e/x"), signal);
    await rig.reads.readCommitAsync(referenceOf("%2e%2e/x"), signal);

    assert.deepEqual(rig.github.urls(), [`${api}/actions/runs/%252e%252e%2Fx`, `${api}/actions/runs/%252e%252e%2Fx/jobs?per_page=100`,
      `${api}/commits/%252e%252e%2Fx`]);
  });
});
