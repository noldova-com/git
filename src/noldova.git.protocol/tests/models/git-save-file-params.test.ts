/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitSaveFileParams } from "../../src/models/git-save-file-params.ts";

describe("GitSaveFileParams", () => {
  it("keeps the folder, the path, the text, the text it replaces and the status it is based on, and reads back the same", () => {
    const params = new GitSaveFileParams("/repo", "src/a.ts", "saved\n", "loaded\n", "f1");

    assert.deepEqual(params.toJson(), { folder: "/repo", path: "src/a.ts", text: "saved\n", expected: "loaded\n", basedOn: "f1" });
    assert.deepEqual(GitSaveFileParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.deepEqual([new GitSaveFileParams("/repo", "a.ts", "", "", "f1").text, new GitSaveFileParams("/repo", "a.ts", "", "", "f1").expected], ["", ""]);
  });

  it("refuses an invalid folder or path, an empty fingerprint, a missing or null text, a missing expected text and an unknown field, naming their path", () => {
    assert.throws(() => new GitSaveFileParams("repo", "a.ts", "x", "y", "f"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitSaveFileParams("/repo", "", "x", "y", "f"), { name: "ProtocolFieldException", field: "path" });
    assert.throws(() => new GitSaveFileParams("/repo", "a.ts", "x", "y", ""), { name: "ProtocolFieldException", field: "basedOn" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "../a.ts", text: "x", expected: "y", basedOn: "f" }, "$.params"),
      { name: "ProtocolFieldException", field: "$.params.path" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", expected: "y", basedOn: "f" }), { name: "JsonException", path: "$.text" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: null, expected: "y", basedOn: "f" }),
      { name: "JsonException", path: "$.text" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: "x", basedOn: "f" }), { name: "JsonException", path: "$.expected" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: "x", expected: "y" }), { name: "JsonException", path: "$.basedOn" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: "x", expected: "y", basedOn: "f", resolution: "Text" }),
      { name: "ProtocolFieldException", field: "$.resolution" });
  });

  it("carries the repository the file was read in only when given it, reading back the same, and refuses one that is empty, naming its path", () => {
    const params = new GitSaveFileParams("/repo", "a.ts", "new", "old", "f1", undefined, "r1");

    assert.deepEqual([params.repository, params.toJson()], ["r1", { folder: "/repo", path: "a.ts", text: "new", expected: "old", basedOn: "f1", repository: "r1" }]);
    assert.deepEqual(GitSaveFileParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: "new", expected: "old", basedOn: "f1", repository: "" }), { name: "ProtocolFieldException", field: "$.repository" });
    assert.throws(() => GitSaveFileParams.fromJson({ folder: "/repo", path: "a.ts", text: "new", expected: "old", basedOn: "f1", repository: 1 }), { name: "JsonException", path: "$.repository" });
  });
});
