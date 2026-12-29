/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitVisibleParams } from "../../src/models/git-visible-params.ts";

describe("GitVisibleParams", () => {
  it("writes whether the window shows, and reads it back", () => {
    for (const visible of [true, false]) {
      const params = new GitVisibleParams(visible);
      assert.deepEqual(params.toJson(), { visible });
      assert.deepEqual(GitVisibleParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    }
  });

  it("refuses a missing visible, one that isn't a boolean and an unknown field, naming its path", () => {
    assert.throws(() => GitVisibleParams.fromJson({}), { name: "JsonException", path: "$.visible" });
    assert.throws(() => GitVisibleParams.fromJson({ visible: "no" }), { name: "JsonException", path: "$.visible" });
    assert.throws(() => GitVisibleParams.fromJson({ visible: true, folder: "/repo" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.folder" });
  });
});
