/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { RunActionAnswer, RunActionOutcome } from "../../src/api/index.ts";

const refused: RunActionAnswer = new RunActionAnswer(RunActionOutcome.Refused, "This workflow is already running");

describe("RunActionAnswer", () => {
  it("keeps its parts as given and returns JSON that reads back the same, for each outcome", () => {
    assert.deepEqual(refused.toJson(), { outcome: "Refused", reason: "This workflow is already running" });
    for (const answer of [refused, ...Object.values(RunActionOutcome).map(t => new RunActionAnswer(t))])
      assert.deepEqual(RunActionAnswer.fromJson(JSON.parse(JSON.stringify(answer.toJson()))), answer);
  });

  it("refuses a blank reason, and a reason for anything but a refusal, naming the parameter", () => {
    assert.throws(() => new RunActionAnswer(RunActionOutcome.Refused, " "), { name: "HostingArgumentException", parameterName: "reason" });
    for (const outcome of [RunActionOutcome.Accepted, RunActionOutcome.Changed, RunActionOutcome.Unanswered])
      assert.throws(() => new RunActionAnswer(outcome, "x"), { name: "HostingArgumentException", parameterName: "reason" }, outcome);
  });

  it("refuses JSON with a field it doesn't define or a part it can't take, naming the field by its path", () => {
    assert.throws(() => RunActionAnswer.fromJson({ ...refused.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => RunActionAnswer.fromJson({ ...refused.toJson(), outcome: "Done" }), { name: "JsonException", path: "$.outcome" });
    assert.throws(() => RunActionAnswer.fromJson({ ...refused.toJson(), outcome: "Accepted" }), { name: "HostingFieldException", field: "$.reason" });
  });
});
