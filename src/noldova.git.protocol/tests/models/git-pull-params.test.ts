/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitPullParams } from "../../src/models/git-pull-params.ts";
import { GitSeenRepository } from "../../src/models/git-seen-repository.ts";

describe("GitPullParams", () => {
  it("keeps its folder and the fingerprint it is based on, and reads back the same", () => {
    const params = new GitPullParams("/repo", "f1");

    assert.deepEqual(params.toJson(), { folder: "/repo", basedOn: "f1" });
    assert.deepEqual(GitPullParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("carries what the person saw only when the caller has it, and refuses one that isn't a record of it", () => {
    const seen = new GitSeenRepository("r1", "main", "a".repeat(40));
    const params = new GitPullParams("/repo", "f1", undefined, seen);
    const json = { folder: "/repo", basedOn: "f1" };

    assert.deepEqual([params.seen, new GitPullParams("/repo", "f1").seen], [seen, null]);
    assert.deepEqual(params.toJson(), { ...json, seen: seen.toJson() });
    assert.deepEqual(GitPullParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitPullParams.fromJson({ ...json, seen: { ...seen.toJson(), branch: "" } }), { name: "ProtocolFieldException", field: "$.seen.branch" });
  });

  it("refuses a relative folder, an empty or missing fingerprint and an unknown field, naming its path", () => {
    assert.throws(() => new GitPullParams("repo", "f"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitPullParams("/repo", ""), { name: "ProtocolFieldException", field: "basedOn" });
    assert.throws(() => GitPullParams.fromJson({ folder: "/repo", basedOn: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.basedOn" });
    assert.throws(() => GitPullParams.fromJson({ folder: "/repo" }), { name: "JsonException", path: "$.basedOn" });
    assert.throws(() => GitPullParams.fromJson({ folder: "/repo", basedOn: "f", force: true }), { name: "ProtocolFieldException", field: "$.force" });
  });
});
