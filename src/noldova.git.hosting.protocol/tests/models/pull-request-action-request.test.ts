/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostReference, MergeMethod, MergeRule, MergeRuleKind, PullRequestAction, PullRequestActionRequest } from "../../src/api/index.ts";

const commit: string = "0123456789abcdef0123456789abcdef01234567";
const pullRequest: HostReference = new HostReference("git-github", "team", "repo", 7);
const behind: MergeRule = new MergeRule(MergeRuleKind.Behind);
const merge: PullRequestActionRequest = new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Merge, null, MergeMethod.Squash, [behind]);

describe("PullRequestActionRequest", () => {
  it("keeps its parts as given and returns JSON that reads back the same, for each action", () => {
    assert.deepEqual(merge.toJson(), { pullRequest: pullRequest.toJson(), commitId: commit, baseBranch: "main", action: "Merge", comment: null, mergeMethod: "Squash",
      skippedRules: [{ kind: "Behind", name: null }] });
    for (const request of [merge, new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Approve),
      new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.RequestChanges, "Please add a test."),
      new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Close)])
      assert.deepEqual(PullRequestActionRequest.fromJson(JSON.parse(JSON.stringify(request.toJson()))), request);
  });

  it("carries the account the person saw, and reads JSON of a caller that names none", () => {
    const close: PullRequestActionRequest = new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Close);
    const named: PullRequestActionRequest = new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Close, null, null, [], undefined, "583231");

    assert.deepEqual([named.toJson(), merge.accountId], [{ ...close.toJson(), accountId: "583231" }, null]);
    assert.deepEqual(PullRequestActionRequest.fromJson(JSON.parse(JSON.stringify(named.toJson()))), named);
    assert.deepEqual(PullRequestActionRequest.fromJson({ ...close.toJson(), accountId: null }), close);
    assert.throws(() => PullRequestActionRequest.fromJson({ ...merge.toJson(), accountId: " " }), { name: "HostingFieldException", field: "$.accountId" });
  });

  it("has a comment exactly for the action that requests changes, neither blank nor longer than the host takes", () => {
    for (const action of [PullRequestAction.Approve, PullRequestAction.Close])
      assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", action, "x"), { name: "HostingArgumentException", parameterName: "comment" }, action);
    for (const comment of [null, " ", "x".repeat(65_537)])
      assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.RequestChanges, comment),
        { name: "HostingArgumentException", parameterName: "comment" });
    assert.equal(new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.RequestChanges, "x".repeat(65_536)).comment?.length, 65_536);
  });

  it("has a way to merge exactly for a merge, and rules to skip, each once, only for a merge", () => {
    assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Merge), { name: "HostingArgumentException", parameterName: "mergeMethod" });
    assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Close, null, MergeMethod.Merge),
      { name: "HostingArgumentException", parameterName: "mergeMethod" });
    assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Close, null, null, [behind]),
      { name: "HostingArgumentException", parameterName: "skippedRules" });
    assert.throws(() => new PullRequestActionRequest(pullRequest, commit, "main", PullRequestAction.Merge, null, MergeMethod.Merge, [behind, behind]),
      { name: "HostingArgumentException", parameterName: "skippedRules" });
  });

  it("refuses a short commit hash, and JSON with a part it can't take, naming the field", () => {
    assert.throws(() => new PullRequestActionRequest(pullRequest, "0123456", "main", PullRequestAction.Close), { name: "HostingArgumentException", parameterName: "commitId" });
    assert.throws(() => PullRequestActionRequest.fromJson({ ...merge.toJson(), baseBranch: "" }), { name: "HostingFieldException", field: "$.baseBranch" });
    assert.throws(() => PullRequestActionRequest.fromJson({ ...merge.toJson(), force: true }), { name: "HostingFieldException", field: "$.force" });
    assert.throws(() => PullRequestActionRequest.fromJson({ ...merge.toJson(), action: "Delete" }), { name: "JsonException", path: "$.action" });
    assert.throws(() => PullRequestActionRequest.fromJson({ ...merge.toJson(), pullRequest: { ...pullRequest.toJson(), number: 0 } }),
      { name: "HostingFieldException", field: "$.pullRequest.number" });
  });
});
