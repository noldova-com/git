/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitPushParams } from "../../src/models/git-push-params.ts";
import { GitSeenRepository } from "../../src/models/git-seen-repository.ts";

describe("GitPushParams", () => {
  it("keeps its folder and the fingerprint it is based on, and reads back the same", () => {
    const params = new GitPushParams("/repo", "f1");

    assert.deepEqual(params.toJson(), { folder: "/repo", basedOn: "f1" });
    assert.deepEqual(GitPushParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("carries where the push is to go only when the caller read it, and refuses an empty mark", () => {
    const params = new GitPushParams("/repo", "f1", undefined, "9c1e");

    assert.deepEqual([params.destination, new GitPushParams("/repo", "f1").destination], ["9c1e", null]);
    assert.deepEqual(params.toJson(), { folder: "/repo", basedOn: "f1", destination: "9c1e" });
    assert.deepEqual(GitPushParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => new GitPushParams("/repo", "f1", undefined, ""), { name: "ProtocolFieldException", field: "destination" });
    assert.throws(() => GitPushParams.fromJson({ folder: "/repo", basedOn: "f1", destination: "" }), { name: "ProtocolFieldException", field: "$.destination" });
    assert.throws(() => GitPushParams.fromJson({ folder: "/repo", basedOn: "f1", destination: null }), { name: "JsonException", path: "$.destination" });
  });

  it("carries what the person saw only when the caller has it, and refuses one that isn't a record of it", () => {
    const seen = new GitSeenRepository("r1", "main", "a".repeat(40));
    const params = new GitPushParams("/repo", "f1", undefined, null, seen);
    const json = { folder: "/repo", basedOn: "f1" };

    assert.deepEqual([params.seen, new GitPushParams("/repo", "f1").seen], [seen, null]);
    assert.deepEqual(params.toJson(), { ...json, seen: seen.toJson() });
    assert.deepEqual(GitPushParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitPushParams.fromJson({ ...json, seen: { ...seen.toJson(), branch: "" } }), { name: "ProtocolFieldException", field: "$.seen.branch" });
  });

  it("refuses a relative folder, an empty or missing fingerprint and an unknown field, naming its path", () => {
    assert.throws(() => new GitPushParams("repo", "f"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitPushParams("/repo", ""), { name: "ProtocolFieldException", field: "basedOn" });
    assert.throws(() => GitPushParams.fromJson({ folder: "/repo", basedOn: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.basedOn" });
    assert.throws(() => GitPushParams.fromJson({ folder: "/repo" }), { name: "JsonException", path: "$.basedOn" });
    assert.throws(() => GitPushParams.fromJson({ folder: "/repo", basedOn: "f", force: true }), { name: "ProtocolFieldException", field: "$.force" });
  });
});
