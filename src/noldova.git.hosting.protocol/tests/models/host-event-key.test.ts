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

class KeyCase {
  public readonly kind: HostEventKind;
  public readonly run: string | null;
  public readonly issue: number | null;
  public readonly field: string;

  public constructor(kind: HostEventKind, run: string | null, issue: number | null, field: string) {
    this.kind = kind;
    this.run = run;
    this.issue = issue;
    this.field = field;
  }
}

describe("HostEventKey", () => {
  it("returns its parts as JSON that reads back the same, with a pull request and a commit or without them", () => {
    const run: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Run, null, commit, "30433642");
    const issue: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Issue, null, null, null, 9);
    const checks: HostEventKey = new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, null, null);

    assert.deepEqual(key.toJson(), { host: "github.com", path: "octocat/hello-world", kind: "PullRequest", pullRequest: 1347, commit, run: null, issue: null });
    assert.deepEqual(HostEventKey.fromJson(JSON.parse(JSON.stringify(key.toJson()))), key);
    assert.deepEqual(HostEventKey.fromJson(run.toJson()), run);
    assert.deepEqual(HostEventKey.fromJson(issue.toJson()), issue);
    assert.deepEqual([run.run, run.issue, issue.run, issue.issue], ["30433642", null, null, 9]);
    assert.deepEqual(HostEventKey.fromJson(checks.toJson()), checks);
    assert.equal(checks.pullRequest, null);
    assert.equal(checks.commit, null);
  });

  it("refuses a blank host, a bad path, an unknown JSON kind, a pull request below 1 and a commit that isn't a full hash, naming the field", () => {
    assert.throws(() => new HostEventKey(" ", "octocat/hello-world", HostEventKind.Checks, null, null), HostingArgumentException);
    assert.throws(() => new HostEventKey(" ", "octocat/hello-world", HostEventKind.Checks, null, null),
      { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new HostEventKey("github.com", "octocat/..", HostEventKind.Checks, null, null),
      { name: "HostingArgumentException", parameterName: "path" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, 0, null),
      { name: "HostingArgumentException", parameterName: "pullRequest" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, 1.5, null),
      { name: "HostingArgumentException", parameterName: "pullRequest" });
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Checks, null, "6dcb09b"),
      { name: "HostingArgumentException", parameterName: "commit" });
    assert.throws(() => HostEventKey.fromJson({ ...key.toJson(), kind: "Release" }), { name: "JsonException", path: "$.kind" });
  });

  it("refuses a pull request change without the pull request's number", () => {
    assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.PullRequest, null, commit),
      { name: "HostingArgumentException", parameterName: "pullRequest", message: "The argument pullRequest is invalid: expected a pull request." });
    assert.throws(() => HostEventKey.fromJson({ ...key.toJson(), pullRequest: null }, "$.key"), { name: "HostingFieldException", field: "$.key.pullRequest" });
  });

  it("refuses a change without the number or id that names it, and one out of its range", () => {
    const cases: readonly KeyCase[] = [new KeyCase(HostEventKind.Reviews, null, null, "pullRequest"), new KeyCase(HostEventKind.Run, null, null, "run"),
      new KeyCase(HostEventKind.Run, "012", null, "run"), new KeyCase(HostEventKind.Checks, "x", null, "run"), new KeyCase(HostEventKind.Issue, null, null, "issue"),
      new KeyCase(HostEventKind.Issue, null, 0, "issue")];

    for (const { kind, run, issue, field } of cases)
      assert.throws(() => new HostEventKey("github.com", "octocat/hello-world", kind, null, commit, run, issue), { name: "HostingArgumentException", parameterName: field },
        `${kind} ${field}`);
    assert.throws(() => HostEventKey.fromJson({ ...key.toJson(), kind: "Issue" }), { name: "HostingFieldException", field: "$.issue" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = key.toJson();

    assert.throws(() => HostEventKey.fromJson({ ...json, branch: "main" }), HostingFieldException);
    assert.throws(() => HostEventKey.fromJson({ ...json, branch: "main" }), { name: "HostingFieldException", field: "$.branch" });
    assert.throws(() => HostEventKey.fromJson({ ...json, commit: commit.toUpperCase() }), { name: "HostingFieldException", field: "$.commit" });
    assert.throws(() => HostEventKey.fromJson({ ...json, pullRequest: "1347" }), { name: "JsonException", path: "$.pullRequest" });
  });
});
