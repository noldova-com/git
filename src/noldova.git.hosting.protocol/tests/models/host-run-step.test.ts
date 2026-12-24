/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { CheckState, HostRunStep } from "../../src/api/index.ts";

const failed: HostRunStep = new HostRunStep(4, "Test", CheckState.Failed, false, 1_000, 2_000);

describe("HostRunStep", () => {
  it("keeps its parts as given and returns JSON that reads back the same, whether it waits, runs, was skipped or was cancelled", () => {
    assert.deepEqual(failed.toJson(), { number: 4, name: "Test", state: "Failed", isCancelled: false, startedAt: 1_000, finishedAt: 2_000 });
    for (const step of [failed, new HostRunStep(5, "Upload", CheckState.Queued, false, null, null), new HostRunStep(4, "Test", CheckState.Running, false, 1, null),
      new HostRunStep(6, "Report", CheckState.Neutral, false, 5, 5), new HostRunStep(4, "Test", CheckState.Neutral, true, 1, null)])
      assert.deepEqual(HostRunStep.fromJson(JSON.parse(JSON.stringify(step.toJson()))), step);
  });

  it("refuses a number at zero, a blank name, a cancelled step that has a verdict and a finish time that can't be, naming the parameter", () => {
    assert.throws(() => new HostRunStep(0, "Test", CheckState.Queued, false, null, null), { name: "HostingArgumentException", parameterName: "number" });
    assert.throws(() => new HostRunStep(1, " ", CheckState.Queued, false, null, null), { name: "HostingArgumentException", parameterName: "name" });
    assert.throws(() => new HostRunStep(1, "Test", CheckState.Failed, true, null, null), { name: "HostingArgumentException", parameterName: "isCancelled" });
    assert.throws(() => new HostRunStep(1, "Test", CheckState.Running, false, 1, 2), { name: "HostingArgumentException", parameterName: "finishedAt" });
  });

  it("refuses JSON with a field it doesn't define, a state it doesn't know or a part out of its range, naming the field by its path", () => {
    assert.throws(() => HostRunStep.fromJson({ ...failed.toJson(), log: "x" }), { name: "HostingFieldException", field: "$.log" });
    assert.throws(() => HostRunStep.fromJson({ ...failed.toJson(), state: "Skipped" }), { name: "JsonException", path: "$.state" });
    assert.throws(() => HostRunStep.fromJson({ ...failed.toJson(), finishedAt: 999 }, "$.steps.0"), { name: "HostingFieldException", field: "$.steps.0.finishedAt" });
  });
});
