/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { BranchPullRequest, CheckState, HostChanges, HostCheck, HostItem, HostPerson, HostPullRequestBatchEntry, HostReference, PullRequestBatchQuery,
  PullRequestReadFailure, ReferenceKind, ReferenceState, RepositoryBranch, ReviewDecision } from "@noldova/git.hosting.protocol";
import { describe, it, vi } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubPullRequestBatch } from "../../src/services/github-pull-request-batch.ts";
import { ApiOutcome } from "../fixtures/api-outcome.fixture.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

type Fields = Readonly<Record<string, unknown>>;

const signal: AbortSignal = new AbortController().signal;
const head = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const created = "2026-11-01T10:00:00Z";
const ended = "2026-11-02T09:30:00Z";
const reset = 1_800_000_900;
const spent: Readonly<Record<string, string>> = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) };
const octocat: Fields = { __typename: "User", login: "octocat", url: "https://github.com/octocat" };
const monalisa: SignedInAccount = new SignedInAccount(2, "monalisa", "gho_monalisa");

function reference(number: number, repository: string = "hello-world", place: string | null = null): HostReference {
  return new HostReference("git-github", "octocat", repository, number, undefined, place);
}

function branch(name: string, path: string = "octocat/hello-world", host: string = "github.com"): RepositoryBranch {
  return new RepositoryBranch(host, path, name);
}

function run(name: string, status: string, conclusion: string | null, permalink: string | null = null): Fields {
  return { __typename: "CheckRun", name, status, conclusion, permalink };
}

function rollup(nodes: readonly Fields[], cursor: string | null = null): Fields {
  return { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes } } };
}

function review(state: string, authorAssociation: string = "MEMBER", author: Fields | null = { login: "hubot" }): Fields {
  return { state, authorAssociation, author };
}

function pull(number: number, extra: Fields = {}, commit: Fields = { statusCheckRollup: null }): Fields {
  return { pullRequest: { number, title: `Pull request ${String(number)}`, url: `https://github.com/octocat/hello-world/pull/${String(number)}`, state: "OPEN",
    isDraft: false, createdAt: created, closedAt: null, mergedAt: null, additions: 10, deletions: 3, changedFiles: 2, baseRefName: "main",
    headRefName: "fix-bug", headRefOid: head, author: octocat, comments: { totalCount: 1 }, latestOpinionatedReviews: { nodes: [] },
    commits: { nodes: [{ commit }] }, ...extra } };
}

function item(number: number, state: ReferenceState = ReferenceState.Open, closedAt: string | null = null, author: string | null = "octocat"): HostItem {
  return new HostItem(reference(number), ReferenceKind.PullRequest, state, `Pull request ${String(number)}`,
    `https://github.com/octocat/hello-world/pull/${String(number)}`, author === null ? null : new HostPerson(author, null, "https://github.com/octocat"),
    Date.parse(created), closedAt === null ? null : Date.parse(closedAt), 1, new HostChanges(10, 3, 2, "fix-bug", "main", head));
}

function answered(number: number, checks: readonly HostCheck[] = []): HostPullRequestBatchEntry {
  return HostPullRequestBatchEntry.answered(new BranchPullRequest(item(number), checks));
}

function failed(failure: PullRequestReadFailure, until: number | null = null): HostPullRequestBatchEntry {
  return HostPullRequestBatchEntry.failed(failure, until);
}

function from(number: number, login: string | null): Fields {
  return { number, headRepositoryOwner: login === null ? null : { login } };
}

function numbers(...nodes: readonly Fields[]): Fields {
  return { owner: { login: "Octocat" }, pullRequests: { nodes } };
}

function graph(...places: readonly (Fields | null)[]): Response {
  return FakeGitHub.json({ data: Object.fromEntries(places.map((place, index) => [`e${String(index)}`, place])) });
}

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly batch: GitHubPullRequestBatch;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.batch = new GitHubPullRequestBatch(new GitHubApi(this.github.fetch), this.signIn);
  }

  public async referencesAsync(...references: readonly HostReference[]): Promise<readonly HostPullRequestBatchEntry[]> {
    return (await this.batch.readAsync(new PullRequestBatchQuery(references, []), signal)).references;
  }

  public variables(): readonly unknown[] {
    return this.github.requests.map(t => Object(t.body).variables);
  }

  public query(index: number): string {
    return String(Object(this.github.requests[index]?.body).query);
  }
}

describe("GitHubPullRequestBatch", () => {
  it("reads pull requests by number and by branch in two requests to GitHub's GraphQL API, with every name as a variable, in the query's order", async () => {
    const rig = new Rig();
    rig.github.answer(graph(numbers(from(9, "hubot"), from(8, null), from(7, "octocat"), from(6, "octocat")), numbers(from(5, "hubot"))), graph(pull(1),
      pull(2), pull(7)));

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([reference(1), reference(2)], [branch("fix-bug"), branch("gone")]), signal);

    assert.deepEqual([batch.references, batch.branches], [[answered(1), answered(2)],
      [answered(7), HostPullRequestBatchEntry.answered(new BranchPullRequest(null, []))]]);
    assert.deepEqual(rig.github.requests.map(t => [t.url, t.init.method, t.header("Authorization"), t.header("Content-Type"), t.init.redirect]),
      Array.from({ length: 2 }, () => ["https://api.github.com/graphql", "POST", "Bearer gho_token", "application/json", "manual"]));
    assert.deepEqual(rig.variables(), [
      { owner0: "octocat", name0: "hello-world", branch0: "fix-bug", owner1: "octocat", name1: "hello-world", branch1: "gone" },
      { owner0: "octocat", name0: "hello-world", number0: 1, owner1: "octocat", name1: "hello-world", number1: 2, owner2: "octocat", name2: "hello-world",
        number2: 7 }]);
    assert.ok(rig.query(0).startsWith("query($owner0: String!, $name0: String!, $branch0: String!, $owner1: String!, $name1: String!, $branch1: String!) { "
      + "e0: repository(owner: $owner0, name: $name0) { owner { login } pullRequests(headRefName: $branch0, first: 100, "));
    assert.ok(rig.query(1).includes(" e2: repository(owner: $owner2, name: $name2) { pullRequest(number: $number2) { ...Read } } } fragment Read on PullRequest { "));
    assert.ok(!rig.github.requests.some((_, index) => /octocat|fix-bug|gho_/u.test(rig.query(index))));
  });

  it("reads each state with the time it ended, an app's name as its account's, no author, and the review decision from reviewers with a say", async () => {
    const rig = new Rig();
    rig.github.answer(graph(pull(1, { isDraft: true }), pull(2, { state: "MERGED", mergedAt: ended, closedAt: created }), pull(3, { state: "CLOSED",
      closedAt: ended }),
      pull(4, { author: { ...octocat, __typename: "Bot" } }), pull(5, { author: null }),
      pull(6, { latestOpinionatedReviews: { nodes: [review("APPROVED"), review("CHANGES_REQUESTED", "OWNER")] } }),
      pull(7, { latestOpinionatedReviews: { nodes: [review("APPROVED", "COLLABORATOR"), review("CHANGES_REQUESTED", "NONE")] } }),
      pull(8, { latestOpinionatedReviews: { nodes: [review("APPROVED", "MEMBER", null)] } })));

    const entries = await rig.referencesAsync(...[1, 2, 3, 4, 5, 6, 7, 8].map(t => reference(t)));

    assert.deepEqual(entries.map(t => t.answer?.pullRequest), [item(1, ReferenceState.Draft), item(2, ReferenceState.Merged, ended),
      item(3, ReferenceState.Closed, ended), item(4, ReferenceState.Open, null, "octocat[bot]"), item(5, ReferenceState.Open, null, null), item(6), item(7),
        item(8)]);
    assert.deepEqual(entries.slice(5).map(t => t.answer?.reviewDecision), [ReviewDecision.ChangesRequested, ReviewDecision.Approved, ReviewDecision.Waiting]);
  });

  it("reads every check run, the ones past the first 100 by the head commit a page at a time, and only for the pull requests that have more", async () => {
    const rig = new Rig();
    const page = "https://github.com/octocat/hello-world/actions/runs/1";
    rig.github.answer(graph(pull(1, {}, rollup([run("build", "COMPLETED", "SUCCESS", page), { __typename: "StatusContext" }, run("lint", "IN_PROGRESS",
      null)])),
      pull(2, {}, rollup([run("one", "QUEUED", null)], "after-one"))), graph({ object: rollup([run("two", "COMPLETED", "FAILURE")], "after-two") }),
    graph({ object: rollup([run("three", "COMPLETED", "SKIPPED")]) }));

    const entries = await rig.referencesAsync(reference(1), reference(2));

    assert.deepEqual(entries, [answered(1, [new HostCheck("build", CheckState.Succeeded, page), new HostCheck("lint", CheckState.Running, null)]),
      answered(2, [new HostCheck("one", CheckState.Queued, null), new HostCheck("two", CheckState.Failed, null), new HostCheck("three", CheckState.Neutral,
        null)])]);
    assert.deepEqual(rig.variables().slice(1), ["after-one", "after-two"].map(t => ({ owner0: "octocat", name0: "hello-world", commit0: head, after0: t })));
  });

  it("fails only the entry GitHub shows no repository or pull request for, gives no access to, errs on or answers unreadably", async () => {
    const rig = new Rig();
    const errors = [{ type: "NOT_FOUND", path: ["e0"] }, { type: "FORBIDDEN", path: ["e1", "pullRequest"] }, { type: "SERVICE", path: ["e2"] },
      { path: ["e3"] },
      { type: null, path: null }, { message: "Something went wrong." }];
    rig.github.answer(FakeGitHub.json({ data: { e0: null, e1: { pullRequest: null }, e2: null, e3: null, e4: { pullRequest: { number: "5" } }, e5: pull(6) },
      errors }));

    const entries = await rig.referencesAsync(...[1, 2, 3, 4, 5, 6].map(t => reference(t)));

    assert.deepEqual(entries, [failed(PullRequestReadFailure.NotFound), failed(PullRequestReadFailure.NotFound), failed(PullRequestReadFailure.Unavailable),
      failed(PullRequestReadFailure.Unavailable), failed(PullRequestReadFailure.Unavailable), answered(6)]);
  });

  it("asks nothing for a GitHub Enterprise server, another host or a path that isn't GitHub's, and nothing without an account", async () => {
    const rig = new Rig(null);
    rig.signIn.servers.set("ghe.example.com", [new SignedInAccount(3, "kim", "ghp_enterprise")]);

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([reference(1, "hello-world", "ghe.example.com"), new HostReference("git-example", "a",
      "b", 1),
      reference(1)], [branch("fix-bug", "octocat/hello-world", "ghe.example.com"), branch("fix-bug", "octocat"), branch("fix-bug", "octocat/hello-world",
        "GitHub.com")]), signal);

    assert.deepEqual([batch.references.map(t => t.failure), batch.branches.map(t => t.failure)], [[PullRequestReadFailure.OtherHost,
      PullRequestReadFailure.OtherHost,
      PullRequestReadFailure.SignedOut], [PullRequestReadFailure.OtherHost, PullRequestReadFailure.OtherHost, PullRequestReadFailure.SignedOut]]);
    assert.deepEqual([rig.github.requests.length, rig.signIn.asked], [0, ["github.com octocat/hello-world"]]);
  });

  it("asks once for each account, only about the repositories it was chosen for, and a used-up limit fails only that account's entries", async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.github.answer(graph(pull(1), pull(3), pull(4)), FakeGitHub.json({}, 403, spent));

    const entries = await rig.referencesAsync(reference(1), reference(2, "Spoon-Knife"), reference(3), reference(4, "other"));

    assert.deepEqual(entries.map(t => [t.answer?.pullRequest?.reference.number ?? null, t.failure, t.rateLimitedUntil]), [[1, null, null],
      [null, PullRequestReadFailure.RateLimited, reset * 1_000], [3, null, null], [4, null, null]]);
    assert.deepEqual(rig.github.requests.map(t => t.header("Authorization")), ["Bearer gho_token", "Bearer gho_monalisa"]);
    assert.deepEqual(rig.variables()[1], { owner0: "octocat", name0: "Spoon-Knife", number0: 2 });
  });

  it("fails the call with the limit's end when every account's is used up, as GitHub says it with 200 too, and with the reason when none can be reached",
    async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.github.answer(FakeGitHub.json({ errors: [{ type: "RATE_LIMITED" }] }, 200, spent), FakeGitHub.json({}, 403, spent));
    const failures: unknown[] = [await rig.referencesAsync(reference(1), reference(2, "spoon-knife")).then(() => null, (error: unknown) => error)];
    rig.github.fail(new TypeError("fetch failed"));
    failures.push(await rig.referencesAsync(reference(1)).then(() => null, (error: unknown) => error));

    assert.deepEqual(failures.map(t => t instanceof MethodFailureException ? [t.failure.code, t.failure.details?.["rateLimitedUntil"] ?? null] : null),
      [[FailureCode.Unavailable, reset * 1_000], [FailureCode.Unavailable, null]]);
  });

  it("keeps what an account answered before a later request of the same call failed, and fails the rest with the reason", async () => {
    const rig = new Rig();
    const more = rollup([], "more");
    rig.github.answer(graph(pull(1), pull(2, {}, more)), FakeGitHub.json({}, 403, spent), graph(pull(1), pull(2, {}, more)), FakeGitHub.json({}, 502));

    const entries = [await rig.referencesAsync(reference(1), reference(2)), await rig.referencesAsync(reference(1), reference(2))];

    assert.deepEqual(entries, [[answered(1), failed(PullRequestReadFailure.RateLimited, reset * 1_000)], [answered(1),
      failed(PullRequestReadFailure.Unavailable)]]);
  });

  it("tells the sign-in a token was refused and answers its entries as signed out beside another account's, as when the account signs out meanwhile",
    async () => {
    const refused = new Rig();
    refused.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    refused.github.answer(graph(pull(1)), FakeGitHub.json({}, 401));
    const switched = new Rig();
    const release = switched.github.hold();

    const reading = switched.referencesAsync(reference(1));
    await switched.github.askedAsync(1);
    switched.signIn.signOut("gho_token");
    release(graph(pull(1)));
    const entries = [await refused.referencesAsync(reference(1), reference(2, "spoon-knife")), await reading];

    assert.deepEqual([entries, refused.signIn.refused], [[[answered(1), failed(PullRequestReadFailure.SignedOut)], [failed(PullRequestReadFailure.SignedOut)]],
      ["gho_monalisa"]]);
  });

  it("fails the entries of a repository whose account can't be looked up, and rethrows an error it doesn't know", async () => {
    const rig = new Rig();
    const unexpected = new RangeError("Unexpected.");
    vi.spyOn(rig.signIn, "tokenForAsync").mockRejectedValueOnce(new MethodFailureException(new Failure(FailureCode.Unavailable, "Unreachable.")))
      .mockResolvedValueOnce("gho_token").mockRejectedValueOnce(unexpected);
    rig.github.answer(graph(pull(2)));

    const entries = await rig.referencesAsync(reference(1, "spoon-knife"), reference(2));
    const failure = await rig.referencesAsync(reference(1)).then(() => null, (error: unknown) => error);

    assert.deepEqual([entries, failure], [[failed(PullRequestReadFailure.Unavailable), answered(2)], unexpected]);
  });

  it("stops with the caller's reason when the caller stops, and answers an empty query without asking", async () => {
    const rig = new Rig();
    const stop = new AbortController();
    const reason = new Error("Stopped.");
    rig.github.hold();

    const reading = rig.batch.readAsync(new PullRequestBatchQuery([reference(1)], []), stop.signal).then(() => null, (error: unknown) => error);
    await rig.github.askedAsync(1);
    stop.abort(reason);

    assert.deepEqual([await reading, await rig.referencesAsync(), rig.github.requests.length], [reason, [], 1]);
  });

  it("refuses an answer that isn't GraphQL's as unreadable", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ message: "Hello" }), FakeGitHub.json({ data: {}, errors: "none" }));

    const codes = [await rig.referencesAsync(reference(1)).then(() => null, ApiOutcome.codeOf), await rig.referencesAsync(reference(1)).then(() => null,
      ApiOutcome.codeOf)];

    assert.deepEqual(codes, [FailureCode.Unavailable, FailureCode.Unavailable]);
  });
});
