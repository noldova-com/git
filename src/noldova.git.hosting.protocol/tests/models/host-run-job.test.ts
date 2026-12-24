/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { CheckState, HostRunJob, HostRunStep } from "../../src/api/index.ts";

const url: string = "https://github.com/team/repo/actions/runs/7/job/8";
const step: HostRunStep = new HostRunStep(1, "Set up job", CheckState.Succeeded, false, 1_000, 1_500);
const failed: HostRunJob = new HostRunJob("8", "Windows x64", CheckState.Failed, false, url, 1_000, 2_000, [step]);

describe("HostRunJob", () => {
  it("keeps its parts as given and returns JSON that reads back the same, also for a job that waits, was skipped or was cancelled", () => {
    assert.deepEqual(failed.toJson(), { id: "8", name: "Windows x64", state: "Failed", isCancelled: false, url, startedAt: 1_000, finishedAt: 2_000,
      steps: [step.toJson()] });
    for (const job of [failed, new HostRunJob("8", "Build", CheckState.Queued, false, null, null, null, []),
      new HostRunJob("8", "Build", CheckState.Neutral, false, url, 5, 5, []), new HostRunJob("8", "Build", CheckState.Neutral, true, url, 5, 9, [step])])
      assert.deepEqual(HostRunJob.fromJson(JSON.parse(JSON.stringify(job.toJson()))), job);
  });

  it("copies the steps it is given", () => {
    const steps: HostRunStep[] = [step];
    const job: HostRunJob = new HostRunJob("8", "Build", CheckState.Running, false, null, 1, null, steps);
    steps.length = 0;

    assert.deepEqual(job.steps, [step]);
  });

  it("refuses an id that can't stand in an address, a blank name, a cancelled job that has a verdict, an address that isn't https and a finish time that can't be, naming the parameter", () => {
    assert.throws(() => new HostRunJob("8/9", "Build", CheckState.Queued, false, null, null, null, []), { name: "HostingArgumentException", parameterName: "id" });
    assert.throws(() => new HostRunJob("8", " ", CheckState.Queued, false, null, null, null, []), { name: "HostingArgumentException", parameterName: "name" });
    assert.throws(() => new HostRunJob("8", "Build", CheckState.Succeeded, true, null, null, null, []), { name: "HostingArgumentException", parameterName: "isCancelled" });
    assert.throws(() => new HostRunJob("8", "Build", CheckState.Queued, false, "http://github.com/x", null, null, []), { name: "HostingArgumentException", parameterName: "url" });
    assert.throws(() => new HostRunJob("8", "Build", CheckState.Queued, false, null, null, 9, []), { name: "HostingArgumentException", parameterName: "finishedAt" });
  });

  it("refuses JSON with a field it doesn't define, a state it doesn't know or a step it can't take, naming the field by its path", () => {
    assert.throws(() => HostRunJob.fromJson({ ...failed.toJson(), runner: "x" }), { name: "HostingFieldException", field: "$.runner" });
    assert.throws(() => HostRunJob.fromJson({ ...failed.toJson(), state: "Skipped" }), { name: "JsonException", path: "$.state" });
    assert.throws(() => HostRunJob.fromJson({ ...failed.toJson(), id: "" }), { name: "HostingFieldException", field: "$.id" });
    assert.throws(() => HostRunJob.fromJson({ ...failed.toJson(), steps: [{ ...step.toJson(), number: 0 }] }, "$.jobs.0"),
      { name: "HostingFieldException", message: /\$\.jobs\.0\.steps.*number/ });
  });
});
