/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { MergeMethod, MergeRule, MergeRuleKind, PullRequestActions, PullRequestBlock } from "../../src/api/index.ts";

const commit: string = "0123456789abcdef0123456789abcdef01234567";
const behind: MergeRule = new MergeRule(MergeRuleKind.Behind);
const open: PullRequestActions = new PullRequestActions(commit, "main", PullRequestBlock.Own, null, [MergeMethod.Squash, MergeMethod.Merge], [behind], true, true, "PRR_1");

describe("PullRequestActions", () => {
  it("keeps its parts as given and returns JSON that reads back the same", () => {
    const blocked: PullRequestActions = new PullRequestActions(commit, "main", null, PullRequestBlock.Draft, [], [], false, false, null);

    assert.deepEqual(open.toJson(), { commitId: commit, baseBranch: "main", reviewBlock: "Own", mergeBlock: null, mergeMethods: ["Squash", "Merge"],
      unmetRules: [{ kind: "Behind", name: null }], canSkipRules: true, canClose: true, ownReviewId: "PRR_1" });
    for (const actions of [open, blocked])
      assert.deepEqual(PullRequestActions.fromJson(JSON.parse(JSON.stringify(actions.toJson()))), actions);
  });

  it("names its account by id and login, both or neither, and reads JSON without one", () => {
    const named: PullRequestActions = new PullRequestActions(commit, "main", null, PullRequestBlock.Draft, [], [], false, false, null, undefined, "583231", "octocat");

    assert.deepEqual(named.toJson(), { commitId: commit, baseBranch: "main", reviewBlock: null, mergeBlock: "Draft", mergeMethods: [], unmetRules: [], canSkipRules: false, canClose: false,
      ownReviewId: null, accountId: "583231", accountLogin: "octocat" });
    assert.deepEqual(PullRequestActions.fromJson(JSON.parse(JSON.stringify(named.toJson()))), named);
    assert.deepEqual([open.accountId, open.accountLogin], [null, null]);
    assert.deepEqual(PullRequestActions.fromJson({ ...open.toJson(), accountId: null, accountLogin: null }), open);
    for (const [id, login] of [["583231", null], [null, "octocat"]] as const)
      assert.throws(() => new PullRequestActions(commit, "main", null, PullRequestBlock.Draft, [], [], false, false, null, undefined, id, login), { name: "HostingArgumentException", parameterName: "accountId" });
    assert.throws(() => PullRequestActions.fromJson({ ...named.toJson(), accountId: " " }), { name: "HostingFieldException", field: "$.accountId" });
    assert.throws(() => PullRequestActions.fromJson({ ...named.toJson(), accountLogin: "" }), { name: "HostingFieldException", field: "$.accountLogin" });
  });

  it("names ways to merge, each once, exactly while nothing blocks a merge", () => {
    for (const [block, methods] of [[null, []], [PullRequestBlock.Draft, [MergeMethod.Merge]], [null, [MergeMethod.Merge, MergeMethod.Merge]]] as const)
      assert.throws(() => new PullRequestActions(commit, "main", null, block, methods, [], false, false, null), { name: "HostingArgumentException", parameterName: "mergeMethods" });
  });

  it("names unmet rules, each once, only while nothing blocks a merge", () => {
    assert.throws(() => new PullRequestActions(commit, "main", null, PullRequestBlock.Draft, [], [behind], false, false, null),
      { name: "HostingArgumentException", parameterName: "unmetRules" });
    assert.throws(() => new PullRequestActions(commit, "main", null, null, [MergeMethod.Merge], [behind, new MergeRule(MergeRuleKind.Behind)], false, false, null),
      { name: "HostingArgumentException", parameterName: "unmetRules" });
  });

  it("refuses a short commit hash, and JSON with a part it can't take, naming the field", () => {
    assert.throws(() => new PullRequestActions("0123456", "main", null, null, [MergeMethod.Merge], [], false, false, null),
      { name: "HostingArgumentException", parameterName: "commitId" });
    assert.throws(() => PullRequestActions.fromJson({ ...open.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => PullRequestActions.fromJson({ ...open.toJson(), mergeMethods: ["Octopus"] }), { name: "HostingFieldException", field: "$.mergeMethods" });
    assert.throws(() => PullRequestActions.fromJson({ ...open.toJson(), unmetRules: [{ kind: "FailedCheck", name: null }] }),
      { name: "HostingFieldException", field: "$.unmetRules.0.name" });
    assert.throws(() => PullRequestActions.fromJson({ ...open.toJson(), ownReviewId: " " }), { name: "HostingFieldException", field: "$.ownReviewId" });
    assert.throws(() => PullRequestActions.fromJson({ ...open.toJson(), baseBranch: " " }), { name: "HostingFieldException", field: "$.baseBranch" });
  });
});
