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
import { BranchPullRequest, CheckState, HostCheck, HostPullRequestBatchEntry, HostReference, PullRequestBatchQuery, PullRequestMergeState, PullRequestReadFailure, ReferenceState,
  ReviewDecision } from "@noldova/git.hosting.protocol";
import { describe, it, vi } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubPullRequestBatch } from "../../src/services/github-pull-request-batch.ts";
import { ApiOutcome } from "../fixtures/api-outcome.fixture.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";
import { type Fields, Graph } from "../fixtures/graph.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const reset = 1_800_000_900;
const spent: Readonly<Record<string, string>> = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) };
const monalisa: SignedInAccount = new SignedInAccount(2, "monalisa", "gho_monalisa");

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

  public failureAsync(...references: readonly HostReference[]): Promise<unknown> {
    return this.referencesAsync(...references).then(() => null, (error: unknown) => error);
  }

  public variables(): readonly unknown[] {
    return this.github.requests.map(t => Object(t.body).variables);
  }

  public query(index: number): string {
    return String(Object(this.github.requests[index]?.body).query);
  }

  public static limitOf(error: unknown): unknown {
    return error instanceof MethodFailureException ? [error.failure.code, error.failure.details?.["rateLimitedUntil"] ?? null] : null;
  }
}

describe("GitHubPullRequestBatch", () => {
  it("reads pull requests by number and by branch in two requests to GitHub's GraphQL API, with every name as a variable, in the query's order", async () => {
    const rig = new Rig();
    rig.github.answer(Graph.answer(Graph.numbers(Graph.from(9, "octocat/hello-world-fork"), Graph.from(8, null), Graph.from(7, "octocat/hello-world"),
      Graph.from(6, "octocat/hello-world")),
      Graph.numbers(Graph.from(5, "hubot/hello-world"))), Graph.answer(Graph.pull(1),
      Graph.pull(2), Graph.pull(7)));

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([Graph.reference(1), Graph.reference(2)], [Graph.branch("fix-bug"),
      Graph.branch("gone")]), signal);

    assert.deepEqual([batch.references, batch.branches], [[Graph.answered(1), Graph.answered(2)],
      [Graph.answered(7), HostPullRequestBatchEntry.answered(new BranchPullRequest(null, []))]]);
    assert.deepEqual(rig.github.requests.map(t => [t.url, t.init.method, t.header("Authorization"), t.header("Content-Type"), t.init.redirect]),
      Array.from({ length: 2 }, () => ["https://api.github.com/graphql", "POST", "Bearer gho_token", "application/json", "manual"]));
    assert.deepEqual(rig.variables(), [
      { owner0: "octocat", name0: "hello-world", branch0: "fix-bug", after0: null, owner1: "octocat", name1: "hello-world", branch1: "gone", after1: null },
      { owner0: "octocat", name0: "hello-world", number0: 1, owner1: "octocat", name1: "hello-world", number1: 2, owner2: "octocat", name2: "hello-world",
        number2: 7 }]);
    assert.ok(rig.query(0).startsWith("query($owner0: String!, $name0: String!, $branch0: String!, $after0: String, "
      + "$owner1: String!, $name1: String!, $branch1: String!, $after1: String) { "
      + "e0: repository(owner: $owner0, name: $name0) { nameWithOwner pullRequests(headRefName: $branch0, first: 100, after: $after0, "));
    assert.ok(rig.query(1).includes(" e2: repository(owner: $owner2, name: $name2) { isArchived viewerPermission pullRequest(number: $number2) { ...Read } } } fragment Read on PullRequest { "));
    const read: string = rig.query(1).slice(rig.query(1).indexOf("fragment Read on PullRequest"));
    assert.deepEqual([/ mergeable /u, / mergeStateStatus /u, / isMergeQueueEnabled /u, / reviewRequests \{ totalCount \} /u].filter(t => !t.test(read)), []);
    assert.ok(!rig.github.requests.some((_, index) => /octocat|fix-bug|gho_/u.test(rig.query(index))));
  });

  it("reads each state with the time it ended, an app's name as its account's, no author, and the review decision from reviewers with a say", async () => {
    const rig = new Rig();
    rig.github.answer(Graph.answer(Graph.pull(1, { isDraft: true }), Graph.pull(2, { state: "MERGED", mergedAt: Graph.ended, closedAt: Graph.created }),
      Graph.pull(3, { state: "CLOSED",
      closedAt: Graph.ended }),
      Graph.pull(4, { author: { ...Graph.octocat, __typename: "Bot" } }), Graph.pull(5, { author: null }),
      Graph.pull(6, { latestOpinionatedReviews: { nodes: [Graph.review("APPROVED"), Graph.review("CHANGES_REQUESTED", "OWNER")] } }),
      Graph.pull(7, { latestOpinionatedReviews: { nodes: [Graph.review("APPROVED", "COLLABORATOR"), Graph.review("CHANGES_REQUESTED", "NONE")] } }),
      Graph.pull(8, { latestOpinionatedReviews: { nodes: [Graph.review("APPROVED", "MEMBER", null)] } })));

    const entries = await rig.referencesAsync(...[1, 2, 3, 4, 5, 6, 7, 8].map(t => Graph.reference(t)));

    assert.deepEqual(entries.map(t => t.answer?.pullRequest), [Graph.item(1, ReferenceState.Draft), Graph.item(2, ReferenceState.Merged, Graph.ended),
      Graph.item(3, ReferenceState.Closed, Graph.ended), Graph.item(4, ReferenceState.Open, null, "octocat[bot]"), Graph.item(5, ReferenceState.Open, null,
        null), Graph.item(6), Graph.item(7),
        Graph.item(8)]);
    assert.deepEqual(entries.slice(5).map(t => t.answer?.reviewDecision), [ReviewDecision.ChangesRequested, ReviewDecision.Approved, ReviewDecision.Waiting]);
  });

  it("says of each pull request whether the account can merge it, and that GitHub hasn't worked it out yet, in one request", async () => {
    const { Ready, Blocked, NotKnown } = PullRequestMergeState;
    const unknown = { mergeable: "UNKNOWN", mergeStateStatus: "UNKNOWN" };
    const pulls: readonly (readonly [PullRequestMergeState, Fields, Fields])[] = [
      [Ready, {}, {}], [Ready, { mergeStateStatus: "UNSTABLE" }, { viewerPermission: "MAINTAIN" }], [Ready, { mergeStateStatus: "HAS_HOOKS" }, { viewerPermission: "ADMIN" }],
      [Blocked, { mergeStateStatus: "BLOCKED" }, {}], [Blocked, { mergeStateStatus: "BEHIND" }, {}], [Blocked, { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }, {}],
      [Blocked, { mergeable: "CONFLICTING", mergeStateStatus: "UNKNOWN" }, {}], [Blocked, { isDraft: true, mergeStateStatus: "DRAFT" }, {}],
      [Blocked, { isDraft: true }, {}], [Blocked, { isMergeQueueEnabled: true }, {}], [Blocked, { ...unknown, state: "MERGED", mergedAt: Graph.ended, closedAt: Graph.ended }, {}],
      [Blocked, { ...unknown, state: "CLOSED", closedAt: Graph.ended }, {}], [Blocked, {}, { viewerPermission: "READ" }], [Blocked, {}, { viewerPermission: "TRIAGE" }],
      [Blocked, unknown, { viewerPermission: null }], [Blocked, {}, { isArchived: true, viewerPermission: "ADMIN" }], [Blocked, { mergeStateStatus: "A_LATER_ONE" }, {}],
      ...["CLEAN", "UNSTABLE", "HAS_HOOKS"].map(t => [Blocked, { mergeable: "A_LATER_ONE", mergeStateStatus: t }, {}] as const),
      [NotKnown, unknown, {}], [NotKnown, { mergeable: "UNKNOWN" }, {}], [NotKnown, { mergeStateStatus: "UNKNOWN" }, {}]];
    const rig = new Rig();
    rig.github.answer(Graph.answer(...pulls.map(([, pull, repository], index) => Graph.pull(index + 1, pull, undefined, repository))));

    const entries = await rig.referencesAsync(...pulls.map((_, index) => Graph.reference(index + 1)));

    assert.deepEqual([entries.map(t => t.answer?.mergeState), rig.github.requests.length], [pulls.map(([state]) => state), 1]);
  });

  it("counts the reviews still asked for beside whether it can be merged, and leaves out a count GitHub doesn't give", async () => {
    const rig = new Rig();
    rig.github.answer(Graph.answer(Graph.pull(1, { reviewRequests: { totalCount: 2 } }), Graph.pull(2), Graph.pull(3, { reviewRequests: null })));

    const entries = await rig.referencesAsync(Graph.reference(1), Graph.reference(2), Graph.reference(3));

    assert.deepEqual(entries.map(t => [t.answer?.mergeState, t.answer?.reviewsAsked]), [["Ready", 2], ["Ready", 0], ["Ready", null]]);
  });

  it("fails only the entry whose count of reviews asked for is below zero, also when its checks go on to another page", async () => {
    const rig = new Rig();
    const wrong = { reviewRequests: { totalCount: -1 } };
    rig.github.answer(Graph.answer(Graph.pull(1, wrong), Graph.pull(2), Graph.pull(3, wrong, Graph.rollup([], "more"))));

    const entries = await rig.referencesAsync(Graph.reference(1), Graph.reference(2), Graph.reference(3));

    assert.deepEqual([entries, rig.github.requests.length], [[Graph.failed(PullRequestReadFailure.Unavailable), Graph.answered(2),
      Graph.failed(PullRequestReadFailure.Unavailable)], 1]);
  });

  it("reads every check run, the ones past the first 100 by the head commit a page at a time, and only for the pull requests that have more", async () => {
    const rig = new Rig();
    const page = "https://github.com/octocat/hello-world/actions/runs/1";
    rig.github.answer(Graph.answer(Graph.pull(1, {}, Graph.rollup([Graph.run("build", "COMPLETED", "SUCCESS", page), { __typename: "StatusContext" },
      Graph.run("lint", "IN_PROGRESS",
      null)])),
      Graph.pull(2, {}, Graph.rollup([Graph.run("one", "QUEUED", null)], "after-one"))), Graph.answer({ object: Graph.rollup([Graph.run("two", "COMPLETED",
        "FAILURE")], "after-two") }),
    Graph.answer({ object: Graph.rollup([Graph.run("three", "COMPLETED", "SKIPPED")]) }));

    const entries = await rig.referencesAsync(Graph.reference(1), Graph.reference(2));

    assert.deepEqual(entries, [Graph.answered(1, [new HostCheck("build", CheckState.Succeeded, page), new HostCheck("lint", CheckState.Running, null)]),
      Graph.answered(2, [new HostCheck("one", CheckState.Queued, null), new HostCheck("two", CheckState.Failed, null), new HostCheck("three",
        CheckState.Neutral,
        null)])]);
    assert.deepEqual(rig.variables().slice(1), ["after-one", "after-two"].map(t => ({ owner0: "octocat", name0: "hello-world", commit0: Graph.head,
      after0: t })));
  });

  it("fails only the entry GitHub shows no repository or pull request for, gives no access to, errs on or answers unreadably", async () => {
    const rig = new Rig();
    const errors = [{ type: "NOT_FOUND", path: ["e0"] }, { type: "FORBIDDEN", path: ["e1", "pullRequest"] }, { type: "SERVICE", path: ["e2"] },
      { path: ["e3"] },
      { type: null, path: null }, { message: "Something went wrong." }];
    rig.github.answer(FakeGitHub.json({ data: { e0: null, e1: { pullRequest: null }, e2: null, e3: null, e4: { pullRequest: { number: "5" } },
      e5: Graph.pull(6) },
      errors }));

    const entries = await rig.referencesAsync(...[1, 2, 3, 4, 5, 6].map(t => Graph.reference(t)));

    assert.deepEqual(entries, [Graph.failed(PullRequestReadFailure.NotFound), Graph.failed(PullRequestReadFailure.NotFound),
      Graph.failed(PullRequestReadFailure.Unavailable),
      Graph.failed(PullRequestReadFailure.Unavailable), Graph.failed(PullRequestReadFailure.Unavailable), Graph.answered(6)]);
  });

  it("asks nothing for a GitHub Enterprise server, another host or a path that isn't GitHub's, and nothing without an account", async () => {
    const rig = new Rig(null);
    rig.signIn.servers.set("ghe.example.com", [new SignedInAccount(3, "kim", "ghp_enterprise")]);

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([Graph.reference(1, "hello-world", "ghe.example.com"), new HostReference("git-example",
      "a",
      "b", 1),
      Graph.reference(1)], [Graph.branch("fix-bug", "octocat/hello-world", "ghe.example.com"), Graph.branch("fix-bug", "octocat"), Graph.branch("fix-bug",
        "octocat/hello-world",
        "GitHub.com")]), signal);

    assert.deepEqual([batch.references.map(t => t.failure), batch.branches.map(t => t.failure)], [[PullRequestReadFailure.OtherHost,
      PullRequestReadFailure.OtherHost,
      PullRequestReadFailure.SignedOut], [PullRequestReadFailure.OtherHost, PullRequestReadFailure.OtherHost, PullRequestReadFailure.SignedOut]]);
    assert.deepEqual([rig.github.requests.length, rig.signIn.asked], [0, ["github.com octocat/hello-world"]]);
  });

  it("asks once for each account, only about the repositories it was chosen for, and a used-up limit fails only that account's entries", async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.github.answer(Graph.answer(Graph.pull(1), Graph.pull(3), Graph.pull(4)), FakeGitHub.json({}, 403, spent));

    const entries = await rig.referencesAsync(Graph.reference(1), Graph.reference(2, "Spoon-Knife"), Graph.reference(3), Graph.reference(4, "other"));

    assert.deepEqual(entries.map(t => [t.answer?.pullRequest?.reference.number ?? null, t.failure, t.rateLimitedUntil]), [[1, null, null],
      [null, PullRequestReadFailure.RateLimited, reset * 1_000], [3, null, null], [4, null, null]]);
    assert.deepEqual(rig.github.requests.map(t => t.header("Authorization")), ["Bearer gho_token", "Bearer gho_monalisa"]);
    assert.deepEqual(rig.variables()[1], { owner0: "octocat", name0: "Spoon-Knife", number0: 2 });
  });

  it("fails the call with the limit's end when every account's is used up, and with the reason when none can be reached", async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.github.answer(FakeGitHub.json({}, 429, spent), FakeGitHub.json({}, 403, spent));
    const failures: unknown[] = [await rig.failureAsync(Graph.reference(1), Graph.reference(2, "spoon-knife"))];
    rig.github.fail(new TypeError("fetch failed"));
    failures.push(await rig.failureAsync(Graph.reference(1)));

    assert.deepEqual(failures.map(t => Rig.limitOf(t)), [[FailureCode.Unavailable, reset * 1_000], [FailureCode.Unavailable, null]]);
  });

  it("knows a used-up limit answered with 200 by the limit's headers or the error's type, and still takes the answer that uses the last point", async () => {
    const rig = new Rig();
    const left = { ...spent, "x-ratelimit-remaining": "12" };
    const answers = [FakeGitHub.json({ errors: [{ message: "Wait." }] }, 200, spent),
      FakeGitHub.json({ data: null, errors: [{ message: "Wait." }] }, 200, spent),
      FakeGitHub.json({ errors: [{ type: "RATE_LIMITED" }] }, 200, left), FakeGitHub.json({ errors: [{ type: "RATE_LIMIT" }] }, 200, left),
      FakeGitHub.json({ errors: [{ message: "Wait." }] }, 200, left), FakeGitHub.json({ message: "Hello" }, 200, spent)];
    const limits: unknown[] = [];
    for (const answer of answers) {
      rig.github.answer(answer);
      limits.push(Rig.limitOf(await rig.failureAsync(Graph.reference(1))));
    }
    rig.github.answer(FakeGitHub.json({ data: { e0: Graph.pull(1), e1: null }, errors: [{ type: "NOT_FOUND", path: ["e1"] }] }, 200, spent));

    assert.deepEqual(limits, [reset * 1_000, reset * 1_000, reset * 1_000, reset * 1_000, null, null].map(t => [FailureCode.Unavailable, t]));
    assert.deepEqual(await rig.referencesAsync(Graph.reference(1), Graph.reference(2)), [Graph.answered(1), Graph.failed(PullRequestReadFailure.NotFound)]);
  });

  it("keeps what an account answered before a later request of the same call failed, and fails the rest with the reason", async () => {
    const rig = new Rig();
    const more = Graph.rollup([], "more");
    rig.github.answer(Graph.answer(Graph.pull(1), Graph.pull(2, {}, more)), FakeGitHub.json({}, 403, spent), Graph.answer(Graph.pull(1), Graph.pull(2, {},
      more)), FakeGitHub.json({}, 502));

    const entries = [await rig.referencesAsync(Graph.reference(1), Graph.reference(2)), await rig.referencesAsync(Graph.reference(1), Graph.reference(2))];

    assert.deepEqual(entries, [[Graph.answered(1), Graph.failed(PullRequestReadFailure.RateLimited, reset * 1_000)], [Graph.answered(1),
      Graph.failed(PullRequestReadFailure.Unavailable)]]);
  });

  it("fails a pull request with a check it can't read, on the first page or a later one, instead of leaving that check out", async () => {
    const rig = new Rig();
    const good = Graph.run("build", "COMPLETED", "SUCCESS");
    const unreadable = { ...Graph.run("test", "COMPLETED", "FAILURE"), name: 5 };
    rig.github.answer(Graph.answer(Graph.pull(1, {}, Graph.rollup([good, unreadable])), Graph.pull(2, {}, Graph.rollup([good], "more")), Graph.pull(3)),
      Graph.answer({ object: Graph.rollup([good, unreadable]) }));

    const entries = await rig.referencesAsync(Graph.reference(1), Graph.reference(2), Graph.reference(3));

    assert.deepEqual(entries, [Graph.failed(PullRequestReadFailure.Unavailable), Graph.failed(PullRequestReadFailure.Unavailable), Graph.answered(3)]);
  });

  it("looks past 100 newer pull requests of forks for the branch's own, and after ten such pages says it couldn't read it rather than that there is none",
    async () => {
    const rig = new Rig();
    const forks = Graph.page("more", Graph.from(9, "hubot/hello-world"));
    rig.github.answer(Graph.answer(forks, forks, Graph.page("more", Graph.from(8, "octocat/hello-world"))), Graph.answer(Graph.numbers(Graph.from(7, "octocat/hello-world")), forks),
      ...Array.from({ length: 8 }, () => Graph.answer(forks)), Graph.answer(Graph.pull(7), Graph.pull(8)));

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([], ["fix-bug", "main", "next"].map(t => Graph.branch(t))), signal);

    assert.deepEqual(batch.branches, [Graph.answered(7), Graph.failed(PullRequestReadFailure.Unavailable), Graph.answered(8)]);
    assert.deepEqual([rig.github.requests.length, rig.variables()[1]], [11, { owner0: "octocat", name0: "hello-world", branch0: "fix-bug", after0: "more",
      owner1: "octocat", name1: "hello-world", branch1: "main", after1: "more" }]);
  });

  it("asks no further when no branch has a pull request of its own", async () => {
    const rig = new Rig();
    rig.github.answer(Graph.answer(Graph.numbers(Graph.from(9, "hubot/hello-world")), Graph.numbers()));

    const batch = await rig.batch.readAsync(new PullRequestBatchQuery([], [Graph.branch("fix-bug"), Graph.branch("gone")]), signal);

    assert.deepEqual(batch.branches.map(t => t.answer?.pullRequest), [null, null]);
    assert.equal(rig.github.requests.length, 1);
  });

  it("answers every entry as signed out when the account signs out before a request that fails for another reason", async () => {
    const outcomes: unknown[] = [];
    for (const isLater of [true, false]) {
      const rig = new Rig();
      if (isLater)
        rig.github.answer(Graph.answer(Graph.pull(1), Graph.pull(2, {}, Graph.rollup([], "more"))));
      const release = rig.github.hold();
      const reading = rig.referencesAsync(Graph.reference(1), Graph.reference(2));
      await rig.github.askedAsync(isLater ? 2 : 1);
      rig.signIn.signOut("gho_token");
      release(FakeGitHub.json({}, 502));
      outcomes.push(await reading);
    }

    const signedOut = Graph.failed(PullRequestReadFailure.SignedOut);
    assert.deepEqual(outcomes, [[signedOut, signedOut], [signedOut, signedOut]]);
  });

  it("tells the sign-in a token was refused and answers its entries as signed out beside another account's, as when the account signs out meanwhile",
    async () => {
    const refused = new Rig();
    refused.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    refused.github.answer(Graph.answer(Graph.pull(1)), FakeGitHub.json({}, 401));
    const switched = new Rig();
    const release = switched.github.hold();

    const reading = switched.referencesAsync(Graph.reference(1));
    await switched.github.askedAsync(1);
    switched.signIn.signOut("gho_token");
    release(Graph.answer(Graph.pull(1)));
    const entries = [await refused.referencesAsync(Graph.reference(1), Graph.reference(2, "spoon-knife")), await reading];

    assert.deepEqual([entries, refused.signIn.refused], [[[Graph.answered(1), Graph.failed(PullRequestReadFailure.SignedOut)],
      [Graph.failed(PullRequestReadFailure.SignedOut)]],
      ["gho_monalisa"]]);
  });

  it("fails the entries of a repository whose account can't be looked up, and rethrows an error it doesn't know", async () => {
    const rig = new Rig();
    const unexpected = new RangeError("Unexpected.");
    vi.spyOn(rig.signIn, "tokenForAsync").mockRejectedValueOnce(new MethodFailureException(new Failure(FailureCode.Unavailable, "Unreachable.")))
      .mockResolvedValueOnce("gho_token").mockRejectedValueOnce(unexpected);
    rig.github.answer(Graph.answer(Graph.pull(2)));

    const entries = await rig.referencesAsync(Graph.reference(1, "spoon-knife"), Graph.reference(2));
    const failure = await rig.referencesAsync(Graph.reference(1)).then(() => null, (error: unknown) => error);

    assert.deepEqual([entries, failure], [[Graph.failed(PullRequestReadFailure.Unavailable), Graph.answered(2)], unexpected]);
  });

  it("stops with the caller's reason when the caller stops, and answers an empty query without asking", async () => {
    const rig = new Rig();
    const stop = new AbortController();
    const reason = new Error("Stopped.");
    rig.github.hold();

    const reading = rig.batch.readAsync(new PullRequestBatchQuery([Graph.reference(1)], []), stop.signal).then(() => null, (error: unknown) => error);
    await rig.github.askedAsync(1);
    stop.abort(reason);

    assert.deepEqual([await reading, await rig.referencesAsync(), rig.github.requests.length], [reason, [], 1]);
  });

  it("refuses an answer that isn't GraphQL's as unreadable", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ message: "Hello" }), FakeGitHub.json({ data: {}, errors: "none" }));

    const codes = [await rig.referencesAsync(Graph.reference(1)).then(() => null, ApiOutcome.codeOf),
      await rig.referencesAsync(Graph.reference(1)).then(() => null,
      ApiOutcome.codeOf)];

    assert.deepEqual(codes, [FailureCode.Unavailable, FailureCode.Unavailable]);
  });
});
