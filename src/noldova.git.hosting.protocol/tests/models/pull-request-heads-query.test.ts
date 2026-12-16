/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, PullRequestHeadsQuery, RepositoryQuery } from "../../src/api/index.ts";

describe("PullRequestHeadsQuery", () => {
  it("asks for the first page without naming it, the same JSON as a repository's", () => {
    const query: PullRequestHeadsQuery = new PullRequestHeadsQuery("github.com", "octocat/hello-world");
    const json = new RepositoryQuery("github.com", "octocat/hello-world").toJson();

    assert.equal(query.page, 1);
    assert.deepEqual(query.toJson(), json);
    assert.deepEqual([PullRequestHeadsQuery.fromJson(json), PullRequestHeadsQuery.fromJson({ ...json, page: 1 })], [query, query]);
  });

  it("returns a later page as JSON that reads back the same", () => {
    const query: PullRequestHeadsQuery = new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site", 3);

    assert.deepEqual(query.toJson(), { host: "dev.azure.com", path: "fabrikam/web/_git/site", page: 3 });
    assert.deepEqual(PullRequestHeadsQuery.fromJson(JSON.parse(JSON.stringify(query.toJson()))), query);
  });

  it("refuses a blank host, a path with a '.' or '..' name and a page that isn't a whole number above zero, naming the parameter", () => {
    assert.throws(() => new PullRequestHeadsQuery(" ", "octocat/hello-world"), { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new PullRequestHeadsQuery("github.com", "octocat/.."), { name: "HostingArgumentException", parameterName: "path" });
    for (const page of [0, -1, 1.5])
      assert.throws(() => new PullRequestHeadsQuery("github.com", "octocat/hello-world", page), { name: "HostingArgumentException", parameterName: "page" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new PullRequestHeadsQuery("github.com", "octocat/hello-world", 2).toJson();

    assert.throws(() => PullRequestHeadsQuery.fromJson({ ...json, branch: "main" }), HostingFieldException);
    assert.throws(() => PullRequestHeadsQuery.fromJson({ ...json, page: 0 }, "$.query"), { name: "HostingFieldException", field: "$.query.page" });
    assert.throws(() => PullRequestHeadsQuery.fromJson({ ...json, page: "2" }), { name: "JsonException", path: "$.page" });
  });
});
