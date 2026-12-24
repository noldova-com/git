/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostPullRequestHead, HostPullRequestHeads, HostReference } from "../../src/api/index.ts";

function rowsOf(count: number): HostPullRequestHead[] {
  return Array.from({ length: count }, (_t, i) => new HostPullRequestHead(new HostReference("git-azure-devops", "fabrikam", "site", i + 1), `Change ${i + 1}`,
    `https://dev.azure.com/fabrikam/web/_git/site/pullrequest/${i + 1}`, `change-${i + 1}`, "main", undefined, "9fceb02d0ae598e95dc970b74767f19372d61af8"));
}

describe("HostPullRequestHeads", () => {
  it("returns its rows, whether there are more and whether signed in as JSON that reads back the same, signed in by default", () => {
    const heads: HostPullRequestHeads = new HostPullRequestHeads(rowsOf(100), true);
    const rows: HostPullRequestHead[] = rowsOf(2);

    assert.deepEqual(new HostPullRequestHeads(rows, false).toJson(), { rows: rows.map(t => t.toJson()), hasMore: false, isSignedIn: true });
    assert.deepEqual(HostPullRequestHeads.fromJson(JSON.parse(JSON.stringify(heads.toJson()))), heads);
    assert.deepEqual([heads.rows.length, heads.hasMore, heads.isSignedIn, HostPullRequestHeads.maximumRows], [100, true, true, 100]);
  });

  it("answers signed out with no rows and none more", () => {
    assert.deepEqual(HostPullRequestHeads.signedOut().toJson(), { rows: [], hasMore: false, isSignedIn: false });
  });

  it("tells a repository the host doesn't show from one without open pull requests, and writes that field for it alone", () => {
    const unseen: HostPullRequestHeads = HostPullRequestHeads.unseen();

    assert.deepEqual(unseen.toJson(), { rows: [], hasMore: false, isSignedIn: true, isVisible: false });
    assert.deepEqual(HostPullRequestHeads.fromJson(JSON.parse(JSON.stringify(unseen.toJson()))), unseen);
    assert.deepEqual([unseen, new HostPullRequestHeads([], false), HostPullRequestHeads.signedOut(),
      HostPullRequestHeads.fromJson({ rows: [], hasMore: false, isSignedIn: true, isVisible: true })].map(t => t.isVisible), [false, true, true, true]);
  });

  it("names the repository's default branch when the host gives it, and writes that field only then", () => {
    const heads: HostPullRequestHeads = new HostPullRequestHeads(rowsOf(1), false, true, undefined, true, "main");

    assert.deepEqual(heads.toJson(), { rows: rowsOf(1).map(t => t.toJson()), hasMore: false, isSignedIn: true, defaultBranch: "main" });
    assert.deepEqual(HostPullRequestHeads.fromJson(JSON.parse(JSON.stringify(heads.toJson()))), heads);
    assert.deepEqual([heads, new HostPullRequestHeads(rowsOf(1), false), new HostPullRequestHeads([], false), HostPullRequestHeads.signedOut(),
      HostPullRequestHeads.unseen()].map(t => t.defaultBranch), ["main", null, null, null, null]);
  });

  it("refuses more rows than 100 and parts that don't go together, such as rows while signed out, naming the parameter", () => {
    assert.throws(() => new HostPullRequestHeads(rowsOf(101), false), { name: "HostingArgumentException", parameterName: "rows",
      message: "The argument rows is invalid: expected at most 100 pull requests, and none while signed out or without the repository." });
    assert.throws(() => new HostPullRequestHeads(rowsOf(1), false, false), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostPullRequestHeads(rowsOf(1), false, true, undefined, false), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostPullRequestHeads(rowsOf(99), true), { name: "HostingArgumentException", parameterName: "hasMore",
      message: "The argument hasMore is invalid: expected more only after 100 pull requests." });
    assert.throws(() => new HostPullRequestHeads([], false, false, undefined, false), { name: "HostingArgumentException", parameterName: "isVisible",
      message: "The argument isVisible is invalid: expected true while signed out." });
    assert.throws(() => new HostPullRequestHeads([], false, true, undefined, true, "main"), { name: "HostingArgumentException", parameterName: "defaultBranch",
      message: "The argument defaultBranch is invalid: expected a default branch only with pull requests." });
    assert.throws(() => new HostPullRequestHeads(rowsOf(1), false, true, undefined, true, " "),
      { name: "HostingArgumentException", parameterName: "defaultBranch" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new HostPullRequestHeads(rowsOf(1), false).toJson();

    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, hasMore: true }, "$.heads"), { name: "HostingFieldException", field: "$.heads.hasMore" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, rows: [{ ...rowsOf(1)[0]?.toJson(), title: "" }] }),
      { name: "HostingFieldException", field: "$.rows.0.title" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, isSignedIn: 1 }), { name: "JsonException", path: "$.isSignedIn" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, isVisible: 1 }), { name: "JsonException", path: "$.isVisible" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, defaultBranch: null }), { name: "JsonException", path: "$.defaultBranch" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, defaultBranch: "" }), { name: "HostingFieldException", field: "$.defaultBranch" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...json, isVisible: false }), { name: "HostingFieldException", field: "$.rows" });
    assert.throws(() => HostPullRequestHeads.fromJson({ ...HostPullRequestHeads.signedOut().toJson(), isVisible: false }),
      { name: "HostingFieldException", field: "$.isVisible" });
  });
});
