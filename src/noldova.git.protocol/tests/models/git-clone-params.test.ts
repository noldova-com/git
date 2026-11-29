/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitCloneParams } from "../../src/models/git-clone-params.ts";

describe("GitCloneParams", () => {
  it("keeps its address, folder and progress id, and reads back the same", () => {
    const params = new GitCloneParams("https://host.example/team/repo.git", "/work/repo", "c1");

    assert.deepEqual(params.toJson(), { url: "https://host.example/team/repo.git", folder: "/work/repo", progress: "c1" });
    assert.deepEqual(GitCloneParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("leaves the progress id out when there is none, and reads a missing one as none", () => {
    const params = new GitCloneParams("git@host.example:team/repo.git", "C:\\work\\repo");

    assert.deepEqual([params.toJson(), GitCloneParams.fromJson(params.toJson()).progress], [{ url: "git@host.example:team/repo.git", folder: "C:\\work\\repo" }, null]);
  });

  it("refuses an empty or multi-line address, a relative folder, an empty progress id and an unknown field, naming its path", () => {
    assert.throws(() => new GitCloneParams("", "/work/repo"), { name: "ProtocolFieldException", field: "url" });
    assert.throws(() => new GitCloneParams("https://host.example/a\nb", "/work/repo"), { name: "ProtocolFieldException", field: "url" });
    assert.throws(() => new GitCloneParams("https://host.example/a", "repo"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitCloneParams("https://host.example/a", "/work/repo", ""), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitCloneParams.fromJson({ url: "", folder: "/work/repo" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.url" });
    assert.throws(() => GitCloneParams.fromJson({ folder: "/work/repo" }), { name: "JsonException", path: "$.url" });
    assert.throws(() => GitCloneParams.fromJson({ url: "https://host.example/a", folder: "/work/repo", depth: 1 }), { name: "ProtocolFieldException", field: "$.depth" });
    assert.throws(() => GitCloneParams.fromJson({ url: "https://host.example/a", folder: "/work/repo", progress: 1 }), { name: "JsonException", path: "$.progress" });
  });
});
