/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitUndoProgress } from "../../src/models/git-undo-progress.ts";

describe("GitUndoProgress", () => {
  it("keeps the undo's progress id, and reads back the same", () => {
    const params = new GitUndoProgress("c1");

    assert.deepEqual(params.toJson(), { progress: "c1" });
    assert.deepEqual(GitUndoProgress.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses an empty or multi-line id and an unknown field, naming its path", () => {
    assert.throws(() => new GitUndoProgress(""), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => new GitUndoProgress("c1\nc2"), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitUndoProgress.fromJson({ progress: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.progress" });
    assert.throws(() => GitUndoProgress.fromJson({}), { name: "JsonException", path: "$.progress" });
    assert.throws(() => GitUndoProgress.fromJson({ progress: "c1", folder: "/work/repo" }), { name: "ProtocolFieldException", field: "$.folder" });
  });
});
