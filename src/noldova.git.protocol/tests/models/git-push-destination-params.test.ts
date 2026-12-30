/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitPushDestinationParams } from "../../src/models/git-push-destination-params.ts";

describe("GitPushDestinationParams", () => {
  it("keeps its folder and the remote's name, and reads back the same", () => {
    const params = new GitPushDestinationParams("/repo", "origin");

    assert.deepEqual(params.toJson(), { folder: "/repo", remote: "origin" });
    assert.deepEqual(GitPushDestinationParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses a relative folder, an empty or missing name, one with a NUL character and an unknown field, naming its path", () => {
    assert.throws(() => new GitPushDestinationParams("repo", "origin"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitPushDestinationParams("/repo", ""), { name: "ProtocolFieldException", field: "remote" });
    assert.throws(() => new GitPushDestinationParams("/repo", "a\u0000b"), { name: "ProtocolFieldException", field: "remote" });
    assert.throws(() => GitPushDestinationParams.fromJson({ folder: "/repo", remote: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.remote" });
    assert.throws(() => GitPushDestinationParams.fromJson({ folder: "/repo" }), { name: "JsonException", path: "$.remote" });
    assert.throws(() => GitPushDestinationParams.fromJson({ folder: "/repo", remote: "origin", url: "x" }), { name: "ProtocolFieldException", field: "$.url" });
  });
});
