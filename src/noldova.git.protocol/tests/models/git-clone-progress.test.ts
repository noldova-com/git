/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { ClonePhase } from "../../src/enums/clone-phase.ts";
import { GitCloneProgress } from "../../src/models/git-clone-progress.ts";

describe("GitCloneProgress", () => {
  it("keeps its id, phase and percent, and reads back the same", () => {
    const progress = new GitCloneProgress("c1", ClonePhase.Resolving, 100);

    assert.deepEqual(progress.toJson(), { progress: "c1", phase: "Resolving", percent: 100 });
    assert.deepEqual(GitCloneProgress.fromJson(JSON.parse(JSON.stringify(progress.toJson()))), progress);
  });

  it("refuses an empty id, a percent outside 0 to 100 or not whole, an unknown phase and an unknown field, naming its path", () => {
    assert.throws(() => new GitCloneProgress("", ClonePhase.Receiving, 0), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => new GitCloneProgress("c1", ClonePhase.Receiving, -1), { name: "ProtocolFieldException", field: "percent" });
    assert.throws(() => new GitCloneProgress("c1", ClonePhase.Receiving, 101), { name: "ProtocolFieldException", field: "percent" });
    assert.throws(() => GitCloneProgress.fromJson({ progress: "c1", phase: "Receiving", percent: 4.5 }, "$.event"), { name: "JsonException", path: "$.event.percent" });
    assert.throws(() => GitCloneProgress.fromJson({ progress: "c1", phase: "Counting", percent: 4 }), { name: "JsonException", path: "$.phase" });
    assert.throws(() => GitCloneProgress.fromJson({ progress: "c1", phase: "Receiving", percent: 4, speed: 1 }), { name: "ProtocolFieldException", field: "$.speed" });
  });
});
