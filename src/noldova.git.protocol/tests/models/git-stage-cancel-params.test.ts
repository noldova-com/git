/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitStageCancelParams } from "../../src/models/git-stage-cancel-params.ts";

describe("GitStageCancelParams", () => {
  it("keeps the stage's progress id, and reads back the same", () => {
    const params = new GitStageCancelParams("c1");

    assert.deepEqual(params.toJson(), { progress: "c1" });
    assert.deepEqual(GitStageCancelParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses an empty or multi-line id and an unknown field, naming its path", () => {
    assert.throws(() => new GitStageCancelParams(""), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => new GitStageCancelParams("c1\nc2"), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitStageCancelParams.fromJson({ progress: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.progress" });
    assert.throws(() => GitStageCancelParams.fromJson({}), { name: "JsonException", path: "$.progress" });
    assert.throws(() => GitStageCancelParams.fromJson({ progress: "c1", folder: "/work/repo" }), { name: "ProtocolFieldException", field: "$.folder" });
  });
});
