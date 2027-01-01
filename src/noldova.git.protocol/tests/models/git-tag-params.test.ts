/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitTagParams } from "../../src/models/git-tag-params.ts";

describe("GitTagParams", () => {
  it("keeps its parts, and reads back the same", () => {
    const params = new GitTagParams("/home/a/repo", "v1.2.0", "f1");

    assert.deepEqual(params.toJson(), { folder: "/home/a/repo", name: "v1.2.0", basedOn: "f1" });
    assert.deepEqual(GitTagParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("carries the commit it was shown at only when the caller has it, and refuses a shortened one", () => {
    const commit = "a".repeat(40);
    const params = new GitTagParams("/repo", "v1", "f1", undefined, commit);

    assert.deepEqual([params.commit, new GitTagParams("/repo", "v1", "f1").commit], [commit, null]);
    assert.deepEqual(params.toJson(), { folder: "/repo", name: "v1", basedOn: "f1", commit });
    assert.deepEqual(GitTagParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitTagParams.fromJson({ folder: "/repo", name: "v1", basedOn: "f1", commit: "abc" }), { name: "ProtocolFieldException", field: "$.commit" });
  });

  it("carries the tag's own object only when the caller has it, and refuses a shortened one", () => {
    const [commit, object] = ["a".repeat(40), "b".repeat(40)];
    const params = new GitTagParams("/repo", "v1", "f1", undefined, commit, object);

    assert.deepEqual([params.object, new GitTagParams("/repo", "v1", "f1", undefined, commit).object], [object, null]);
    assert.deepEqual(params.toJson(), { folder: "/repo", name: "v1", basedOn: "f1", commit, object });
    assert.deepEqual(GitTagParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitTagParams.fromJson({ ...params.toJson(), object: "abc" }), { name: "ProtocolFieldException", field: "$.object" });
  });

  it("refuses a part out of its range, a missing part and an unknown field, naming its path", () => {
    const json = new GitTagParams("/home/a/repo", "v1.2.0", "f1").toJson();
    assert.throws(() => GitTagParams.fromJson({ ...json, folder: "repo" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.folder" });
    assert.throws(() => GitTagParams.fromJson({ ...json, name: "v1 2" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.name" });
    assert.throws(() => GitTagParams.fromJson({ ...json, basedOn: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.basedOn" });
    assert.throws(() => GitTagParams.fromJson({ ...json, folder: undefined }), { name: "JsonException", path: "$.folder" });
    assert.throws(() => GitTagParams.fromJson({ ...json, force: true }), { name: "ProtocolFieldException", field: "$.force" });
  });
});
