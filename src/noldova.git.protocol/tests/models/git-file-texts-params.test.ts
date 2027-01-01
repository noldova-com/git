/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitFileTextsParams } from "../../src/models/git-file-texts-params.ts";

describe("GitFileTextsParams", () => {
  it("keeps the folder, the path and the side, and reads back the same", () => {
    for (const staged of [false, true]) {
      const params = new GitFileTextsParams("/repo", "src/a.ts", staged);

      assert.deepEqual(params.toJson(), { folder: "/repo", path: "src/a.ts", staged });
      assert.deepEqual(GitFileTextsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    }
  });

  it("keeps a staged rename's original path, and refuses one that is invalid or comes without the staged change", () => {
    const params = new GitFileTextsParams("/repo", "docs/new.txt", true, undefined, "a.txt");

    assert.deepEqual(params.toJson(), { folder: "/repo", path: "docs/new.txt", staged: true, originalPath: "a.txt" });
    assert.deepEqual(GitFileTextsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => new GitFileTextsParams("/repo", "docs/new.txt", false, undefined, "a.txt"), { name: "ProtocolFieldException", field: "originalPath" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "docs/new.txt", staged: true, originalPath: "../a.txt" }),
      { name: "ProtocolFieldException", field: "$.originalPath" });
  });

  it("refuses an invalid folder or path, a missing or non-boolean side and an unknown field, naming their path", () => {
    assert.throws(() => new GitFileTextsParams("repo", "a.ts", false), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitFileTextsParams("/repo", "/a.ts", false), { name: "ProtocolFieldException", field: "path" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "../a.ts", staged: false }, "$.params"),
      { name: "ProtocolFieldException", field: "$.params.path" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", staged: false }), { name: "JsonException", path: "$.path" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "a.ts" }), { name: "JsonException", path: "$.staged" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "a.ts", staged: "yes" }), { name: "JsonException", path: "$.staged" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "a.ts", staged: false, basedOn: "f" }),
      { name: "ProtocolFieldException", field: "$.basedOn" });
  });

  it("carries the repository the file was read in only when given it, reading back the same, and refuses one that is empty, naming its path", () => {
    const params = new GitFileTextsParams("/repo", "a.ts", false, undefined, null, "r1");

    assert.deepEqual([params.repository, params.toJson()], ["r1", { folder: "/repo", path: "a.ts", staged: false, repository: "r1" }]);
    assert.deepEqual(GitFileTextsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "a.ts", staged: false, repository: "" }), { name: "ProtocolFieldException", field: "$.repository" });
    assert.throws(() => GitFileTextsParams.fromJson({ folder: "/repo", path: "a.ts", staged: false, repository: 1 }), { name: "JsonException", path: "$.repository" });
  });
});
