/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostEventKey, HostEventKind, HostingArgumentException, HostingFieldException } from "../../src/api/index.ts";

const commit: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const key: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.PullRequest, 1347, commit);

describe("HostEventKey", () => {
  it("returns its parts as JSON that reads back the same, with a pull request and a commit or without them", () => {
    const push: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Push, null, commit);
    const checks: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, null, null);

    assert.deepEqual(key.toJson(), { host: "github.com", path: "octocat/hello-world", kind: "PullRequest", pullRequest: 1347, commit });
    assert.deepEqual(HostEventKey.fromJson(JSON.parse(JSON.stringify(key.toJson()))), key);
    assert.deepEqual(HostEventKey.fromJson(push.toJson()), push);
    assert.deepEqual(HostEventKey.fromJson(checks.toJson()), checks);
    assert.equal(checks.pullRequest, null);
    assert.equal(checks.commit, null);
  });

  it("refuses a blank host, a bad path, an unknown JSON kind, a pull request below 1 and a commit that isn't a full hash, naming the field", () => {
    assert.throws(() => new HostEventKey(" ", "octocat/hello-world", HostEventKind.Push, null, null), HostingArgumentException);
    assert.throws(() => new HostEventKey(" ", "octocat/hello-world", HostEventKind.Push, null, null),
      { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new HostEventKey("github.com", "octocat/..", HostEventKind.Push, null, null),
      { name: "HostingArgumentException", parameterName: "path" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, 0, null),
      { name: "HostingArgumentException", parameterName: "pullRequest" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, 1.5, null),
      { name: "HostingArgumentException", parameterName: "pullRequest" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Push, null, "6dcb09b"),
      { name: "HostingArgumentException", parameterName: "commit" });
    assert.throws(() => HostEventKey.fromJson({ ...key.toJson(), kind: "Release" }), { name: "JsonException", path: "$.kind" });
  });

  it("refuses a pull request change without the pull request's number", () => {
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.PullRequest, null, commit),
      { name: "HostingArgumentException", parameterName: "pullRequest", message: "The argument pullRequest is invalid: expected a pull request." });
    assert.throws(() => HostEventKey.fromJson({ ...key.toJson(), pullRequest: null }, "$.key"), { name: "HostingFieldException", field: "$.key.pullRequest" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = key.toJson();

    assert.throws(() => HostEventKey.fromJson({ ...json, branch: "main" }), HostingFieldException);
    assert.throws(() => HostEventKey.fromJson({ ...json, branch: "main" }), { name: "HostingFieldException", field: "$.branch" });
    assert.throws(() => HostEventKey.fromJson({ ...json, commit: commit.toUpperCase() }), { name: "HostingFieldException", field: "$.commit" });
    assert.throws(() => HostEventKey.fromJson({ ...json, pullRequest: "1347" }), { name: "JsonException", path: "$.pullRequest" });
  });
});
