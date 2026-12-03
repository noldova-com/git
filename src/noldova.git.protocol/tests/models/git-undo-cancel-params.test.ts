/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitUndoCancelParams } from "../../src/models/git-undo-cancel-params.ts";

describe("GitUndoCancelParams", () => {
  it("keeps the undo's progress id, and reads back the same", () => {
    const params = new GitUndoCancelParams("c1");

    assert.deepEqual(params.toJson(), { progress: "c1" });
    assert.deepEqual(GitUndoCancelParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses an empty or multi-line id and an unknown field, naming its path", () => {
    assert.throws(() => new GitUndoCancelParams(""), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => new GitUndoCancelParams("c1\nc2"), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitUndoCancelParams.fromJson({ progress: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.progress" });
    assert.throws(() => GitUndoCancelParams.fromJson({}), { name: "JsonException", path: "$.progress" });
    assert.throws(() => GitUndoCancelParams.fromJson({ progress: "c1", folder: "/work/repo" }), { name: "ProtocolFieldException", field: "$.folder" });
  });
});
