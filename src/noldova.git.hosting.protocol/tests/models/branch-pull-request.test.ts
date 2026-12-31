/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { BranchPullRequest, CheckState, HostChanges, HostCheck, HostingArgumentException, HostingFieldException, HostItem, HostPerson, HostReference,
  PullRequestMergeState, ReferenceKind, ReferenceState, ReviewDecision } from "../../src/api/index.ts";

const commit: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const pullRequest: HostItem = new HostItem(new HostReference("git-github", "octocat", "hello-world", 1), ReferenceKind.PullRequest, ReferenceState.Draft,
  "Update the readme", "https://github.com/octocat/hello-world/pull/1", new HostPerson("monalisa", null, null),
  1_800_000_000_000, null, 0, new HostChanges(1, 0, 1, "feature/readme", "main", commit));
const issue: HostItem = new HostItem(new HostReference("git-github", "octocat", "hello-world", 2), ReferenceKind.Issue, ReferenceState.Open,
  "Found a bug", "https://github.com/octocat/hello-world/issues/2", null, 1_800_000_000_000, null, 0, null);
const build: HostCheck = new HostCheck("build", CheckState.Succeeded, "https://github.com/octocat/hello-world/actions/runs/1");
const lint: HostCheck = new HostCheck("lint", CheckState.Running, null);

function check(state: CheckState): HostCheck {
  return new HostCheck(state, state, null);
}

function stateOf(...states: readonly CheckState[]): CheckState | null {
  return new BranchPullRequest(pullRequest, states.map(check)).checksState;
}

describe("BranchPullRequest", () => {
  it("returns a pull request with its checks as JSON that reads back the same", () => {
    const found: BranchPullRequest = new BranchPullRequest(pullRequest, [build, lint]);

    assert.deepEqual(found.toJson(), {
      pullRequest: pullRequest.toJson(),
      checks: [
        { name: "build", state: "Succeeded", url: "https://github.com/octocat/hello-world/actions/runs/1" },
        { name: "lint", state: "Running", url: null }
      ],
      reviewDecision: "Waiting",
      approvals: null,
      mergeState: null,
      reviewsAsked: null
    });
    assert.deepEqual(BranchPullRequest.fromJson(JSON.parse(JSON.stringify(found.toJson()))), found);
  });

  it("takes no pull request and no checks for a branch without one, and returns it as JSON that reads back the same", () => {
    const none: BranchPullRequest = new BranchPullRequest(null, []);

    assert.deepEqual(none.toJson(), { pullRequest: null, checks: [], reviewDecision: null, approvals: null, mergeState: null, reviewsAsked: null });
    assert.deepEqual(BranchPullRequest.fromJson(none.toJson()), none);
    assert.equal(none.checksState, null);
  });

  it("carries each review decision of a pull request, and reads it back from its JSON", () => {
    const decisions: readonly ReviewDecision[] = [ReviewDecision.Waiting, ReviewDecision.ChangesRequested, ReviewDecision.Approved];

    const read = decisions.map(t => BranchPullRequest.fromJson(new BranchPullRequest(pullRequest, [build], t).toJson()).reviewDecision);

    assert.deepEqual(read, ["Waiting", "ChangesRequested", "Approved"]);
  });

  it("reads an answer without a review decision as waiting for a pull request, and none without one", () => {
    const json = new BranchPullRequest(pullRequest, [build]).toJson();
    const { reviewDecision: _found, ...older } = json;

    assert.equal(BranchPullRequest.fromJson(older).reviewDecision, ReviewDecision.Waiting);
    assert.equal(BranchPullRequest.fromJson({ pullRequest: null, checks: [] }).reviewDecision, null);
  });

  it("refuses a review decision without a pull request, or a pull request without one, naming the decision", () => {
    assert.throws(() => new BranchPullRequest(null, [], ReviewDecision.Approved), { name: "HostingArgumentException", parameterName: "reviewDecision",
      message: "The argument reviewDecision is invalid: expected a review decision exactly for a pull request." });
    assert.throws(() => new BranchPullRequest(pullRequest, [], null), { name: "HostingArgumentException", parameterName: "reviewDecision" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: null, checks: [], reviewDecision: "Approved" }),
      { name: "HostingFieldException", field: "$.reviewDecision" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], reviewDecision: null }),
      { name: "HostingFieldException", field: "$.reviewDecision" });
  });

  it("carries a pull request's approvals when the host counts them, none by default, and reads an answer without them as none", () => {
    const counted: BranchPullRequest = new BranchPullRequest(pullRequest, [build], ReviewDecision.Approved, 2);
    const { approvals: _found, ...older } = new BranchPullRequest(pullRequest, [build]).toJson();

    assert.deepEqual([counted.approvals, BranchPullRequest.fromJson(counted.toJson()).approvals, new BranchPullRequest(pullRequest, []).approvals,
      BranchPullRequest.fromJson(older).approvals, BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], approvals: 0 }).approvals],
    [2, 2, null, null, 0]);
  });

  it("refuses approvals without a pull request or below zero, naming the approvals", () => {
    assert.throws(() => new BranchPullRequest(null, [], null, 1),
      { name: "HostingArgumentException", parameterName: "approvals", message: "The argument approvals is invalid: expected no approvals, since there is no pull request." });
    assert.throws(() => new BranchPullRequest(pullRequest, [], ReviewDecision.Waiting, -1), { name: "HostingArgumentException", parameterName: "approvals" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: null, checks: [], approvals: 0 }), { name: "HostingFieldException", field: "$.approvals" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], approvals: 1.5 }), { name: "JsonException", path: "$.approvals" });
  });

  it("carries each merge state of a pull request, none by default, and reads an answer without one as none", () => {
    const states: readonly PullRequestMergeState[] = [PullRequestMergeState.Ready, PullRequestMergeState.Blocked, PullRequestMergeState.NotKnown];
    const read = states.map(t => BranchPullRequest.fromJson(new BranchPullRequest(pullRequest, [build], ReviewDecision.Waiting, null, undefined, t).toJson()).mergeState);
    const { mergeState: unsaid, ...older } = new BranchPullRequest(pullRequest, [build]).toJson();

    assert.deepEqual([read, unsaid, BranchPullRequest.fromJson(older).mergeState, BranchPullRequest.fromJson({ ...older, mergeState: null }).mergeState],
      [["Ready", "Blocked", "NotKnown"], null, null, null]);
  });

  it("refuses a merge state without a pull request, or one it doesn't know, naming the merge state", () => {
    assert.throws(() => new BranchPullRequest(null, [], null, null, undefined, PullRequestMergeState.Ready), { name: "HostingArgumentException",
      parameterName: "mergeState", message: "The argument mergeState is invalid: expected no merge state, since there is no pull request." });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: null, checks: [], mergeState: "Blocked" }), { name: "HostingFieldException", field: "$.mergeState" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], mergeState: "Clean" }), { name: "JsonException", path: "$.mergeState" });
  });

  it("carries how many reviews are asked for, none by default, and reads an answer without them as none", () => {
    const asked: BranchPullRequest = new BranchPullRequest(pullRequest, [build], ReviewDecision.Waiting, null, undefined, null, 2);
    const { reviewsAsked: unsaid, ...older } = new BranchPullRequest(pullRequest, [build]).toJson();

    assert.deepEqual([asked.reviewsAsked, BranchPullRequest.fromJson(asked.toJson()).reviewsAsked, unsaid, BranchPullRequest.fromJson(older).reviewsAsked,
      BranchPullRequest.fromJson({ ...older, reviewsAsked: 0 }).reviewsAsked], [2, 2, null, null, 0]);
  });

  it("refuses reviews asked for without a pull request or below zero, naming them", () => {
    assert.throws(() => new BranchPullRequest(null, [], null, null, undefined, null, 1), { name: "HostingArgumentException", parameterName: "reviewsAsked",
      message: "The argument reviewsAsked is invalid: expected no reviews asked for, since there is no pull request." });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: null, checks: [], reviewsAsked: 0 }), { name: "HostingFieldException", field: "$.reviewsAsked" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], reviewsAsked: -1 }),
      { name: "HostingFieldException", field: "$.reviewsAsked" });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], reviewsAsked: 1.5 }), { name: "JsonException", path: "$.reviewsAsked" });
  });

  it("refuses a review decision it doesn't know, naming its path", () => {
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: pullRequest.toJson(), checks: [], reviewDecision: "Dismissed" }),
      { name: "JsonException", path: "$.reviewDecision" });
  });

  it("refuses an issue in place of the pull request, naming the pull request", () => {
    assert.throws(() => new BranchPullRequest(issue, []), HostingArgumentException);
    assert.throws(() => new BranchPullRequest(issue, []),
      { name: "HostingArgumentException", parameterName: "pullRequest", message: "The argument pullRequest is invalid: expected a pull request." });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: issue.toJson(), checks: [] }), { name: "HostingFieldException", field: "$.pullRequest" });
  });

  it("refuses checks without a pull request, naming the checks", () => {
    assert.throws(() => new BranchPullRequest(null, [build]),
      { name: "HostingArgumentException", parameterName: "checks", message: "The argument checks is invalid: expected no checks, since there is no pull request." });
    assert.throws(() => BranchPullRequest.fromJson({ pullRequest: null, checks: [build.toJson()] }), { name: "HostingFieldException", field: "$.checks" });
  });

  it("keeps its own copy of the checks", () => {
    const checks: HostCheck[] = [build];
    const kept: BranchPullRequest = new BranchPullRequest(pullRequest, checks);
    checks.push(lint);

    assert.deepEqual(kept.checks, [build]);
  });

  it("sums up its checks by the worst state among them", () => {
    assert.equal(stateOf(), null);
    assert.equal(stateOf(CheckState.Neutral), CheckState.Neutral);
    assert.equal(stateOf(CheckState.Neutral, CheckState.Succeeded), CheckState.Succeeded);
    assert.equal(stateOf(CheckState.Succeeded, CheckState.Queued, CheckState.Neutral), CheckState.Queued);
    assert.equal(stateOf(CheckState.Queued, CheckState.Running, CheckState.Succeeded), CheckState.Running);
    assert.equal(stateOf(CheckState.Running, CheckState.Succeeded, CheckState.Failed, CheckState.Queued, CheckState.Neutral), CheckState.Failed);
  });

  it("refuses JSON with a field it doesn't define, naming the field by its path", () => {
    const json = new BranchPullRequest(pullRequest, [build]).toJson();

    assert.throws(() => BranchPullRequest.fromJson({ ...json, branch: "feature/readme" }), HostingFieldException);
    assert.throws(() => BranchPullRequest.fromJson({ ...json, branch: "feature/readme" }), { name: "HostingFieldException", field: "$.branch" });
    assert.throws(() => BranchPullRequest.fromJson({ ...json, checks: [{ ...build.toJson(), summary: "x" }] }), { name: "HostingFieldException", field: "$.checks.0.summary" });
  });

  it("names the path of a bad field in its pull request or one of its checks", () => {
    const json = new BranchPullRequest(pullRequest, [build, lint]).toJson();
    const author = { login: "", avatar: null, url: null };

    assert.throws(() => BranchPullRequest.fromJson({ ...json, pullRequest: { ...pullRequest.toJson(), author } }), { name: "HostingFieldException", field: "$.pullRequest.author.login" });
    assert.throws(() => BranchPullRequest.fromJson({ ...json, checks: [build.toJson(), { ...lint.toJson(), name: " " }] }), { name: "HostingFieldException", field: "$.checks.1.name" });
    assert.throws(() => BranchPullRequest.fromJson({ ...json, checks: [build.toJson(), "lint"] }), { name: "JsonException", path: "$.checks.1" });
    assert.throws(() => BranchPullRequest.fromJson({ ...json, checks: null }), { name: "JsonException", path: "$.checks" });
  });
});
