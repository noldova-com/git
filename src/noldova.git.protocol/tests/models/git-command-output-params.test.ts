/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitCommandOutputParams } from "../../src/models/git-command-output-params.ts";

describe("GitCommandOutputParams", () => {
  it("keeps the command's id, and reads back the same", () => {
    const params = new GitCommandOutputParams("7");

    assert.deepEqual(params.toJson(), { id: "7" });
    assert.deepEqual(GitCommandOutputParams.fromJson(params.toJson()), params);
  });

  it("refuses an empty id, one of two lines and a field it doesn't define, naming its path", () => {
    assert.throws(() => new GitCommandOutputParams(""), { name: "ProtocolFieldException", field: "id" });
    assert.throws(() => GitCommandOutputParams.fromJson({ id: "7\n8" }), { name: "ProtocolFieldException", field: "$.id" });
    assert.throws(() => GitCommandOutputParams.fromJson({ id: "7", more: 1 }), { name: "ProtocolFieldException", field: "$.more" });
  });
});
