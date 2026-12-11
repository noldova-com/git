/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostActivityReference, HostCommit, HostPerson, ReferenceKind } from "../../src/api/index.ts";

const reference: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627");
const hash: string = "5f8d627d".padEnd(40, "0");
const url: string = `https://github.com/team/repo/commit/${hash}`;
const author: HostPerson = new HostPerson("Ada", null, null);

function commitOf(additions: number = 3, deletions: number = 2, changedFiles: number = 1): HostCommit {
  return new HostCommit(reference, hash, "Use the production limit", url, author, 1_000, additions, deletions, changedFiles);
}

describe("HostCommit", () => {
  it("keeps its parts as given and returns JSON that reads back the same", () => {
    const commit: HostCommit = commitOf();
    const json = commit.toJson();

    assert.deepEqual([commit.commit, commit.title, commit.url, commit.author, commit.authoredAt, commit.additions, commit.deletions, commit.changedFiles],
      [hash, "Use the production limit", url, author, 1_000, 3, 2, 1]);
    assert.deepEqual(json, { reference: reference.toJson(), commit: hash, title: "Use the production limit", url, author: author.toJson(), authoredAt: 1_000,
      additions: 3, deletions: 2, changedFiles: 1 });
    assert.deepEqual(HostCommit.fromJson(JSON.parse(JSON.stringify(json))), commit);
  });

  it("takes no author, no changes and no file count", () => {
    const empty: HostCommit = new HostCommit(reference, hash, "Merge", url, null, 1, 0, 0, 0);
    const uncounted: HostCommit = new HostCommit(reference, hash, "Merge", url, null, 1, 0, 0, null);

    assert.deepEqual([HostCommit.fromJson(JSON.parse(JSON.stringify(empty.toJson()))), HostCommit.fromJson(JSON.parse(JSON.stringify(uncounted.toJson())))],
      [empty, uncounted]);
  });

  it("refuses a run's reference, a short hash, a blank title, an address that isn't https, a time at zero and a count below zero", () => {
    const run: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "7");

    assert.throws(() => new HostCommit(run, hash, "x", url, null, 1, 0, 0, 0),
      { name: "HostingArgumentException", parameterName: "reference", message: "The argument reference is invalid: expected a reference to a commit." });
    assert.throws(() => new HostCommit(reference, "5f8d627", "x", url, null, 1, 0, 0, 0), { name: "HostingArgumentException", parameterName: "commit" });
    assert.throws(() => new HostCommit(reference, hash, "\t", url, null, 1, 0, 0, 0), { name: "HostingArgumentException", parameterName: "title" });
    assert.throws(() => new HostCommit(reference, hash, "x", "ftp://github.com", null, 1, 0, 0, 0), { name: "HostingArgumentException", parameterName: "url" });
    assert.throws(() => new HostCommit(reference, hash, "x", url, null, 0, 0, 0, 0), { name: "HostingArgumentException", parameterName: "authoredAt" });
    assert.throws(() => commitOf(-1), { name: "HostingArgumentException", parameterName: "additions" });
    assert.throws(() => commitOf(0, -1), { name: "HostingArgumentException", parameterName: "deletions" });
    assert.throws(() => commitOf(0, 0, 0.5), { name: "HostingArgumentException", parameterName: "changedFiles" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = commitOf().toJson();

    assert.throws(() => HostCommit.fromJson({ ...json, branch: "main" }), { name: "HostingFieldException", field: "$.branch" });
    assert.throws(() => HostCommit.fromJson({ ...json, commit: "abc" }), { name: "HostingFieldException", field: "$.commit" });
    assert.throws(() => HostCommit.fromJson({ ...json, reference: { ...reference.toJson(), id: "ABCDEFG" } }), { name: "HostingFieldException", field: "$.reference.id" });
    assert.throws(() => HostCommit.fromJson({ ...json, additions: null }), { name: "JsonException", path: "$.additions" });
  });
});
