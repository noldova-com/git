/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitCloneCancelParams } from "../../src/models/git-clone-cancel-params.ts";

describe("GitCloneCancelParams", () => {
  it("keeps the clone's progress id, and reads back the same", () => {
    const params = new GitCloneCancelParams("c1");

    assert.deepEqual(params.toJson(), { progress: "c1" });
    assert.deepEqual(GitCloneCancelParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses an empty or multi-line id and an unknown field, naming its path", () => {
    assert.throws(() => new GitCloneCancelParams(""), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => new GitCloneCancelParams("c1\nc2"), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitCloneCancelParams.fromJson({ progress: "" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.progress" });
    assert.throws(() => GitCloneCancelParams.fromJson({}), { name: "JsonException", path: "$.progress" });
    assert.throws(() => GitCloneCancelParams.fromJson({ progress: "c1", folder: "/work/repo" }), { name: "ProtocolFieldException", field: "$.folder" });
  });
});
