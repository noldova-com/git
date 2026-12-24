/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostActivityReference, HostBranch, HostPerson, HostPullRequestHead, HostReference, ReferenceKind } from "../../src/api/index.ts";

const reference: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Branch, "feature/greeting");
const hash: string = "5f8d627d".padEnd(40, "0");
const url: string = "https://github.com/team/repo/tree/feature/greeting";
const author: HostPerson = new HostPerson("Ada", null, null);
const pullRequest: HostPullRequestHead = new HostPullRequestHead(new HostReference("git-github", "team", "repo", 7), "Greet by name",
  "https://github.com/team/repo/pull/7", "feature/greeting", "main", undefined, hash);

describe("HostBranch", () => {
  it("keeps its parts as given and returns JSON that reads back the same", () => {
    const branch: HostBranch = new HostBranch(reference, url, hash, "Use the production limit", author, 1_000, pullRequest);
    const json = branch.toJson();

    assert.deepEqual([branch.reference, branch.url, branch.commit, branch.title, branch.author, branch.authoredAt, branch.pullRequest],
      [reference, url, hash, "Use the production limit", author, 1_000, pullRequest]);
    assert.deepEqual(json, { reference: reference.toJson(), url, commit: hash, title: "Use the production limit", author: author.toJson(), authoredAt: 1_000,
      pullRequest: pullRequest.toJson() });
    assert.deepEqual(HostBranch.fromJson(JSON.parse(JSON.stringify(json))), branch);
  });

  it("takes a commit without a message, no author and no pull request", () => {
    const empty: HostBranch = new HostBranch(reference, url, hash, "", null, 1, null);

    assert.deepEqual(HostBranch.fromJson(JSON.parse(JSON.stringify(empty.toJson()))), empty);
  });

  it("refuses a commit's reference, an address that isn't https, a short hash and a time at zero, naming the parameter", () => {
    const commit: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627");

    assert.throws(() => new HostBranch(commit, url, hash, "x", null, 1, null),
      { name: "HostingArgumentException", parameterName: "reference", message: "The argument reference is invalid: expected a reference to a branch." });
    assert.throws(() => new HostBranch(reference, "ftp://github.com", hash, "x", null, 1, null), { name: "HostingArgumentException", parameterName: "url" });
    assert.throws(() => new HostBranch(reference, url, "5f8d627", "x", null, 1, null), { name: "HostingArgumentException", parameterName: "commit" });
    assert.throws(() => new HostBranch(reference, url, hash, "x", null, 0, null), { name: "HostingArgumentException", parameterName: "authoredAt" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new HostBranch(reference, url, hash, "x", null, 1, pullRequest).toJson();

    assert.throws(() => HostBranch.fromJson({ ...json, additions: 1 }), { name: "HostingFieldException", field: "$.additions" });
    assert.throws(() => HostBranch.fromJson({ ...json, reference: { ...reference.toJson(), id: "a..b" } }), { name: "HostingFieldException", field: "$.reference.id" });
    assert.throws(() => HostBranch.fromJson({ ...json, pullRequest: { ...pullRequest.toJson(), title: " " } }),
      { name: "HostingFieldException", field: "$.pullRequest.title" });
    assert.throws(() => HostBranch.fromJson({ ...json, title: null }), { name: "JsonException", path: "$.title" });
  });
});
