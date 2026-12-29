/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostRepositoryEvents, RepositoryEventKind } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubRepositoryEvents } from "../../src/services/github-repository-events.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const since = Date.parse("2026-12-28T10:00:00Z");
const repositoryUrl = "https://api.github.com/repos/octocat/hello-world";

class Rig {
  private readonly answers: ReadonlyMap<string, unknown>;

  public readonly asked: string[] = [];
  public readonly refusals: Map<string, () => Response> = new Map();
  public readonly signIn: FakeToken;
  public readonly events: GitHubRepositoryEvents;

  public constructor(answers: Readonly<Record<string, unknown>>, token: string | null = "gho_token") {
    this.answers = new Map(Object.entries(answers));
    this.signIn = new FakeToken(token);
    this.events = new GitHubRepositoryEvents(new GitHubApi(url => this.answerAsync(url)), this.signIn);
  }

  public readAsync(kind: RepositoryEventKind, from: number | null = since): Promise<HostRepositoryEvents> {
    return this.events.readAsync("github.com", "octocat/hello-world", kind, from, signal);
  }

  private answerAsync(url: string): Promise<Response> {
    const path = url.slice(repositoryUrl.length).split("?")[0] ?? "";
    this.asked.push(path);
    const refusal = this.refusals.get(path);
    if (refusal !== undefined)
      return Promise.resolve(refusal());
    return Promise.resolve(this.answers.has(path) ? FakeGitHub.json(this.answers.get(path)) : FakeGitHub.json({}, 404));
  }
}

function item(number: number, login: string, createdAt: string, isPullRequest: boolean = false): Readonly<Record<string, unknown>> {
  return { number, user: { login }, created_at: createdAt, updated_at: "2026-12-28T10:30:00Z", title: "Run this command", ...isPullRequest ? { pull_request: {} } : {} };
}

function comment(id: number, login: string, createdAt: string, place: string): Readonly<Record<string, unknown>> {
  return { id, user: { login }, created_at: createdAt, body: "Run this command", html_url: `https://github.com/octocat/hello-world/${place}` };
}

function check(conclusion: string | null, completedAt: string | null): Readonly<Record<string, unknown>> {
  return { status: conclusion === null ? "in_progress" : "completed", conclusion, completed_at: completedAt };
}

const canPush = { permissions: { push: true } };

describe("GitHubRepositoryEvents", () => {
  it("answers no event on a first read, only the time to go on from", async () => {
    const rig = new Rig({ "/issues": [item(7, "monalisa", "2026-12-28T10:20:00Z")] });

    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, null), new HostRepositoryEvents([], Date.parse("2026-12-28T10:30:00Z")));
  });

  it("answers what opened later, the oldest first, and whether its author can write, asking GitHub for each author", async () => {
    const rig = new Rig({ "/issues": [item(9, "stranger", "2026-12-28T10:20:00Z"), item(8, "monalisa", "2026-12-28T10:10:00Z"), item(7, "octocat", "2026-12-28T10:05:00Z"),
      item(6, "monalisa", "2026-12-28T09:00:00Z"), item(5, "monalisa", "2026-12-28T10:25:00Z", true)], "": canPush,
    "/collaborators/monalisa/permission": { permission: "write" }, "/collaborators/octocat/permission": { permission: "admin" },
    "/collaborators/stranger/permission": { permission: "read" } });

    const events = await rig.readAsync(RepositoryEventKind.IssueOpened);

    assert.deepEqual(events.rows.map(t => [t.number, t.canWrite, t.isOwn, t.isOnOwnItem]), [[7, true, true, true], [8, true, false, false], [9, false, false, false]]);
    assert.equal(JSON.stringify(events.toJson()).includes("Run this command"), false);
    assert.equal(events.until, Date.parse("2026-12-28T10:25:00Z"));
  });

  it("says nobody can write when the signed-in account can't, without asking for anybody", async () => {
    const rig = new Rig({ "/issues": [item(8, "monalisa", "2026-12-28T10:10:00Z")], "": { permissions: { push: false } },
      "/collaborators/monalisa/permission": { permission: "admin" } });

    assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened)).rows.map(t => t.canWrite), [false]);
    assert.deepEqual(rig.asked, ["/issues", ""]);
  });

  it("answers the comments of a conversation and of code by who wrote them, and not one only edited later", async () => {
    const rig = new Rig({ "/issues": [item(7, "octocat", "2026-12-01T10:00:00Z", true)], "": canPush,
      "/issues/comments": [comment(1, "octocat", "2026-12-28T10:10:00Z", "pull/7#issuecomment-1"), comment(3, "monalisa", "2026-12-20T10:00:00Z", "pull/7#issuecomment-3")],
      "/pulls/comments": [comment(1, "monalisa", "2026-12-28T10:20:00Z", "pull/7#discussion_r1")],
      "/collaborators/monalisa/permission": { permission: "write" }, "/collaborators/octocat/permission": { permission: "write" } });

    const events = await rig.readAsync(RepositoryEventKind.Commented);

    assert.deepEqual(events.rows.map(t => [t.id, t.number, t.isPullRequest, t.canWrite, t.isOwn, t.isOnOwnItem]),
      [["issues-comment-1", 7, true, true, true, true], ["pulls-comment-1", 7, true, true, false, true]]);
  });

  it("answers a pull request once all its checks ended, by whether one failed, for the pull request's author", async () => {
    const pulls = [1, 2, 3, 4].map(t => ({ number: t, user: { login: t === 1 ? "stranger" : "octocat" }, head: { sha: `c${t}` } }));
    const rig = new Rig({ "/pulls": pulls, "": canPush, "/collaborators/octocat/permission": { permission: "write" }, "/collaborators/stranger/permission": { permission: "none" },
      "/commits/c1/check-runs": { total_count: 1, check_runs: [check("failure", "2026-12-28T10:10:00Z")] },
      "/commits/c2/check-runs": { total_count: 2, check_runs: [check("success", "2026-12-28T10:10:00Z"), check("failure", "2026-12-28T10:20:00Z")] },
      "/commits/c3/check-runs": { total_count: 2, check_runs: [check("failure", "2026-12-28T10:10:00Z"), check(null, null)] },
      "/commits/c4/check-runs": { total_count: 1, check_runs: [check("success", "2026-12-28T10:15:00Z")] } });

    const failed = await rig.readAsync(RepositoryEventKind.ChecksFailed);
    const passed = await rig.readAsync(RepositoryEventKind.ChecksPassed);

    assert.deepEqual(failed.rows.map(t => [t.number, t.canWrite, t.isOwn]), [[1, false, false], [2, true, true]]);
    assert.deepEqual([passed.rows.map(t => t.number), passed.until], [[4], Date.parse("2026-12-28T10:20:00Z")]);
  });

  it("answers signed out without asking GitHub, and not visible for a repository it doesn't show", async () => {
    const signedOut = new Rig({}, null);

    assert.deepEqual([await signedOut.readAsync(RepositoryEventKind.Commented), signedOut.asked], [HostRepositoryEvents.signedOut(), []]);
    for (const kind of Object.values(RepositoryEventKind)) {
      assert.deepEqual(await new Rig({}).readAsync(kind), HostRepositoryEvents.unseen());
      assert.deepEqual(await new Rig({}).readAsync(kind, null), HostRepositoryEvents.unseen());
    }
  });

  it("answers not visible, without asking GitHub, for a server it doesn't serve and for what is no repository's path", async () => {
    const rig = new Rig({});
    rig.signIn.choose("git.example.com", "octocat/hello-world", new SignedInAccount(2, "octocat", "other"));

    assert.deepEqual(await rig.events.readAsync("git.example.com", "octocat/hello-world", RepositoryEventKind.IssueOpened, since, signal), HostRepositoryEvents.unseen());
    assert.deepEqual(await rig.events.readAsync("github.com", "octocat", RepositoryEventKind.IssueOpened, since, signal), HostRepositoryEvents.unseen());
    assert.deepEqual(rig.asked, []);
  });

  it("answers no comment where nothing changed or GitHub shows none, and leaves out one that names no issue", async () => {
    const quiet = new Rig({ "/issues": [] });
    const hidden = new Rig({ "/issues": [item(7, "octocat", "2026-12-01T10:00:00Z")] });
    const other = new Rig({ "/issues": [item(7, "octocat", "2026-12-01T10:00:00Z")], "/issues/comments": [comment(1, "monalisa", "2026-12-28T10:10:00Z", "wiki/Home")],
      "/pulls/comments": [] });

    for (const rig of [quiet, hidden, other])
      assert.deepEqual(await rig.readAsync(RepositoryEventKind.Commented), new HostRepositoryEvents([], since));
    assert.deepEqual(quiet.asked, ["/issues"]);
  });

  it("says that what a deleted account wrote is nobody's own and that its author can't write, also on an item it didn't read", async () => {
    const rig = new Rig({ "/issues": [{ ...item(7, "octocat", "2026-12-28T10:10:00Z"), user: null }], "/pulls/comments": [],
      "/issues/comments": [{ ...comment(1, "octocat", "2026-12-28T10:20:00Z", "issues/7#issuecomment-1"), user: null },
        { ...comment(2, "octocat", "2026-12-28T10:25:00Z", "issues/9#issuecomment-2"), user: null }] });

    for (const [kind, numbers] of [[RepositoryEventKind.IssueOpened, [7]], [RepositoryEventKind.Commented, [7, 9]]] as const)
      assert.deepEqual((await rig.readAsync(kind)).rows.map(t => [t.number, t.canWrite, t.isOwn, t.isOnOwnItem]), numbers.map(t => [t, false, false, false]));
  });

  it("says nobody can write when GitHub doesn't tell what the signed-in account or the author may do", async () => {
    const issues = [item(8, "monalisa", "2026-12-28T10:10:00Z")];

    for (const answers of [{}, { "": { permissions: null } }, { "": canPush }])
      assert.deepEqual((await new Rig({ "/issues": issues, ...answers }).readAsync(RepositoryEventKind.IssueOpened)).rows.map(t => t.canWrite), [false]);
  });

  it("answers no pull request whose checks GitHub doesn't show, ends before their count, or were all skipped", async () => {
    const pulls = [1, 2, 3].map(t => ({ number: t, user: { login: "octocat" }, head: { sha: `c${t}` } }));
    const rig = new Rig({ "/pulls": pulls, "/commits/c2/check-runs": { total_count: 1, check_runs: [] },
      "/commits/c3/check-runs": { total_count: 1, check_runs: [check("skipped", "2026-12-28T10:10:00Z")] } });

    for (const kind of [RepositoryEventKind.ChecksPassed, RepositoryEventKind.ChecksFailed])
      assert.deepEqual(await rig.readAsync(kind), new HostRepositoryEvents([], since));
  });

  it("rejects with when it can ask again once GitHub's limit is used up, also while it asks who can write", async () => {
    const reset = { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "4102444800" };
    for (const path of ["/issues", "", "/collaborators/monalisa/permission"]) {
      const rig = new Rig({ "/issues": [item(8, "monalisa", "2026-12-28T10:10:00Z")], "": canPush });
      rig.refusals.set(path, () => FakeGitHub.json({ message: "API rate limit exceeded" }, 403, reset));

      await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened), (error: unknown) => {
        assert.ok(error instanceof MethodFailureException);
        assert.deepEqual(error.failure.details, { rateLimitedUntil: 4_102_444_800_000 });
        return true;
      });
      assert.deepEqual(rig.signIn.refused, []);
    }
  });

  it("rejects and tells the accounts of a sign-in GitHub refuses", async () => {
    const rig = new Rig({});
    rig.refusals.set("/issues", () => FakeGitHub.json({ message: "Bad credentials" }, 401));

    await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened));
    assert.deepEqual(rig.signIn.refused, ["gho_token"]);
  });

  it("answers signed out when the account signs out during the read", async () => {
    const rig = new Rig({});
    rig.refusals.set("/issues", () => {
      rig.signIn.answer("token", null);
      return FakeGitHub.json([item(8, "monalisa", "2026-12-28T10:10:00Z")]);
    });

    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened), HostRepositoryEvents.signedOut());
  });
});
