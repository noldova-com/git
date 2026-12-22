/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostReference, PullRequestBatchQuery, RepositoryBranch } from "../../src/api/index.ts";

const branch: RepositoryBranch = new RepositoryBranch("github.com", "octocat/hello-world", "fix-bug");

function references(count: number): readonly HostReference[] {
  return Array.from({ length: count }, (_, index) => new HostReference("git-github", "octocat", "hello-world", index + 1));
}

describe("PullRequestBatchQuery", () => {
  it("returns its references and branches as JSON that reads back the same", () => {
    const [reference] = references(1);
    const query: PullRequestBatchQuery = new PullRequestBatchQuery(references(1), [branch]);

    assert.deepEqual(query.toJson(), { references: [reference?.toJson()], branches: [branch.toJson()] });
    assert.deepEqual(PullRequestBatchQuery.fromJson(JSON.parse(JSON.stringify(query.toJson()))), query);
  });

  it("takes 50 references and branches together and refuses one more, naming the parameter or the field", () => {
    const full: PullRequestBatchQuery = new PullRequestBatchQuery(references(49), [branch]);

    assert.deepEqual([PullRequestBatchQuery.maximumCount, full.references.length, full.branches.length], [50, 49, 1]);
    assert.throws(() => new PullRequestBatchQuery(references(50), [branch]), { name: "HostingArgumentException", parameterName: "references" });
    assert.throws(() => PullRequestBatchQuery.fromJson({ references: references(50).map(t => t.toJson()), branches: [branch.toJson()] }, "$.query"),
      { name: "HostingFieldException", field: "$.query.references" });
  });

  it("refuses JSON with a field it doesn't define, and names a part's field by its path", () => {
    assert.throws(() => PullRequestBatchQuery.fromJson({ references: [], branches: [], page: 1 }), HostingFieldException);
    assert.throws(() => PullRequestBatchQuery.fromJson({ references: [] }), { name: "JsonException", path: "$.branches" });
    assert.throws(() => PullRequestBatchQuery.fromJson({ references: [], branches: [{ ...branch.toJson(), branch: " " }] }),
      { name: "HostingFieldException", field: "$.branches.0.branch" });
  });
});
