/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitBranchParams } from "../../src/models/git-branch-params.ts";
import { GitSeenRepository } from "../../src/models/git-seen-repository.ts";

describe("GitBranchParams", () => {
  it("keeps its folder, branch name and the fingerprint it is based on, and reads back the same", () => {
    const params = new GitBranchParams("/repo", "feature/view", "f1");

    assert.deepEqual(params.toJson(), { folder: "/repo", name: "feature/view", basedOn: "f1" });
    assert.deepEqual(GitBranchParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("takes a branch name git accepts, of 1 to 255 characters, and refuses one git would read as an option", () => {
    const expected = { name: "ProtocolFieldException", field: "name", message: /^The field name is invalid: expected a branch name git accepts: 1 to 255 characters, not - first/ };

    assert.equal(new GitBranchParams("/repo", "b".repeat(255), "f").name.length, 255);
    for (const name of ["", "b".repeat(256), "-f", "--orphan=x", "a..b", "x.lock", "a b", "a~1"])
      assert.throws(() => new GitBranchParams("/repo", name, "f"), expected);
    assert.throws(() => GitBranchParams.fromJson({ folder: "/repo", name: "-f", basedOn: "f" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.name" });
  });

  it("answers whether it takes a name without throwing, by the same rules", () => {
    const names: readonly string[] = ["feature/view", "b".repeat(255), "", "b".repeat(256), "-f", "@", "HEAD", "a..b", "a@{1", "a.", "a/.b", "a//b", "x.lock", "a b", "a~1"];

    assert.deepEqual(names.map(t => GitBranchParams.isBranchName(t)), [true, true, false, false, false, false, false, false, false, false, false, false, false, false, false]);
  });

  it("carries what the person saw only when the caller has it, and refuses one that isn't a record of it", () => {
    const seen = new GitSeenRepository("r1", "main", "a".repeat(40));
    const params = new GitBranchParams("/repo", "main", "f1", undefined, null, seen);
    const json = { folder: "/repo", name: "main", basedOn: "f1" };

    assert.deepEqual([params.seen, new GitBranchParams("/repo", "main", "f1").seen], [seen, null]);
    assert.deepEqual(params.toJson(), { ...json, seen: seen.toJson() });
    assert.deepEqual(GitBranchParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitBranchParams.fromJson({ ...json, seen: { ...seen.toJson(), branch: "" } }), { name: "ProtocolFieldException", field: "$.seen.branch" });
  });

  it("carries the commit the branch was shown at only when the caller has it, and refuses a shortened one", () => {
    const commit = "a".repeat(40);
    const params = new GitBranchParams("/repo", "main", "f1", undefined, commit);

    assert.deepEqual([params.commit, new GitBranchParams("/repo", "main", "f1").commit], [commit, null]);
    assert.deepEqual(params.toJson(), { folder: "/repo", name: "main", basedOn: "f1", commit });
    assert.deepEqual(GitBranchParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitBranchParams.fromJson({ folder: "/repo", name: "main", basedOn: "f1", commit: "abc" }), { name: "ProtocolFieldException", field: "$.commit" });
  });

  it("carries the remote's branch that was chosen only when there is one, and refuses one of another name or that git refuses", () => {
    const json = { folder: "/repo", name: "main", basedOn: "f1" };
    const params = new GitBranchParams("/repo", "main", "f1", undefined, null, null, "origin/main");

    assert.deepEqual([params.remoteBranch, new GitBranchParams("/repo", "main", "f1").remoteBranch], ["origin/main", null]);
    assert.deepEqual(params.toJson(), { ...json, remoteBranch: "origin/main" });
    assert.deepEqual(GitBranchParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    for (const remoteBranch of ["main", "origin/other", "origin/the-main", "-origin/main"])
      assert.throws(() => GitBranchParams.fromJson({ ...json, remoteBranch }), { name: "ProtocolFieldException", field: "$.remoteBranch" });
  });

  it("refuses a relative folder, an empty or missing fingerprint and an unknown field, naming its path", () => {
    assert.throws(() => new GitBranchParams("repo", "main", "f"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitBranchParams("/repo", "main", ""), { name: "ProtocolFieldException", field: "basedOn" });
    assert.throws(() => GitBranchParams.fromJson({ folder: "/repo", name: "main" }), { name: "JsonException", path: "$.basedOn" });
    assert.throws(() => GitBranchParams.fromJson({ folder: "/repo", name: "main", basedOn: "f", force: true }), { name: "ProtocolFieldException", field: "$.force" });
  });
});
