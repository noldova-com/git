/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitStatusParams } from "../../src/models/git-status-params.ts";

describe("GitStatusParams", () => {
  it("counts by default, writing only the folder, as GitFolderParams does, and reads back the same", () => {
    const params = new GitStatusParams("/work/repo");

    assert.deepEqual([params.counted, params.toJson()], [true, { folder: "/work/repo" }]);
    assert.deepEqual(GitStatusParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.deepEqual(GitStatusParams.fromJson({ folder: "/work/repo", counted: true }), params);
  });

  it("writes counted only when false, and reads it back", () => {
    const params = new GitStatusParams("C:\\work\\repo", false);

    assert.deepEqual(params.toJson(), { folder: "C:\\work\\repo", counted: false });
    assert.deepEqual(GitStatusParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses a relative folder, a counted that isn't a boolean and an unknown field, naming its path", () => {
    assert.throws(() => new GitStatusParams("repo", false), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => GitStatusParams.fromJson({ folder: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.folder" });
    assert.throws(() => GitStatusParams.fromJson({}), { name: "JsonException", path: "$.folder" });
    assert.throws(() => GitStatusParams.fromJson({ folder: "/repo", counted: "no" }), { name: "JsonException", path: "$.counted" });
    assert.throws(() => GitStatusParams.fromJson({ folder: "/repo", depth: 1 }), { name: "ProtocolFieldException", field: "$.depth" });
  });
});
