/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitStageProgress } from "../../src/models/git-stage-progress.ts";

describe("GitStageProgress", () => {
  it("keeps its id and its files done of the total, at both ends too, and reads back the same", () => {
    const progress = new GitStageProgress("s1", 8000, 25000);

    assert.deepEqual(progress.toJson(), { progress: "s1", done: 8000, total: 25000 });
    assert.deepEqual(GitStageProgress.fromJson(JSON.parse(JSON.stringify(progress.toJson()))), progress);
    assert.deepEqual([new GitStageProgress("s1", 0, 0).done, new GitStageProgress("s1", 5, 5).done], [0, 5]);
  });

  it("refuses an empty id, a count that isn't whole and from zero, more done than the total and a field it doesn't define, naming its path", () => {
    assert.throws(() => GitStageProgress.fromJson({ progress: "", done: 0, total: 0 }), { name: "ProtocolFieldException", field: "$.progress" });
    assert.throws(() => GitStageProgress.fromJson({ progress: "s", done: -1, total: 0 }), { name: "ProtocolFieldException", field: "$.done" });
    assert.throws(() => new GitStageProgress("s", 0, 1.5), { name: "ProtocolFieldException", field: "total" });
    assert.throws(() => GitStageProgress.fromJson({ progress: "s", done: 6, total: 5 }), { name: "ProtocolFieldException", field: "$.done" });
    assert.throws(() => GitStageProgress.fromJson({ progress: "s", done: 0, total: 0, all: 1 }), { name: "ProtocolFieldException", field: "$.all" });
  });
});
