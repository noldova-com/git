/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { PullRequestActionAnswer, PullRequestActionOutcome } from "../../src/api/index.ts";

const refused: PullRequestActionAnswer = new PullRequestActionAnswer(PullRequestActionOutcome.Refused, "Pull Request is not mergeable");

describe("PullRequestActionAnswer", () => {
  it("keeps its parts as given and returns JSON that reads back the same, for each outcome", () => {
    assert.deepEqual(refused.toJson(), { outcome: "Refused", reason: "Pull Request is not mergeable" });
    for (const answer of [refused, ...Object.values(PullRequestActionOutcome).map(t => new PullRequestActionAnswer(t))])
      assert.deepEqual(PullRequestActionAnswer.fromJson(JSON.parse(JSON.stringify(answer.toJson()))), answer);
  });

  it("refuses a blank reason, and a reason for anything but a refusal, naming the parameter", () => {
    assert.throws(() => new PullRequestActionAnswer(PullRequestActionOutcome.Refused, " "), { name: "HostingArgumentException", parameterName: "reason" });
    for (const outcome of [PullRequestActionOutcome.Accepted, PullRequestActionOutcome.Changed, PullRequestActionOutcome.RulesChanged, PullRequestActionOutcome.Unanswered])
      assert.throws(() => new PullRequestActionAnswer(outcome, "x"), { name: "HostingArgumentException", parameterName: "reason" }, outcome);
  });

  it("refuses JSON with a field it doesn't define or a part it can't take, naming the field by its path", () => {
    assert.throws(() => PullRequestActionAnswer.fromJson({ ...refused.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => PullRequestActionAnswer.fromJson({ ...refused.toJson(), outcome: "Done" }), { name: "JsonException", path: "$.outcome" });
    assert.throws(() => PullRequestActionAnswer.fromJson({ ...refused.toJson(), outcome: "Accepted" }), { name: "HostingFieldException", field: "$.reason" });
  });
});
