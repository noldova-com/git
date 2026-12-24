/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CheckState, type HostRunJob, type HostRunStep } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { RunStepsChoice } from "../../../src/app/models/run-steps-choice.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

function openOf(choice: RunStepsChoice, job: HostRunJob): number[] {
  return job.steps.filter(t => choice.isOpen(job, t)).map(t => t.number);
}

function jobOf(state: CheckState, ...steps: HostRunStep[]): HostRunJob {
  return RunSamples.job("1", "Build", state, 10, steps);
}

const passed: HostRunStep = RunSamples.step(1, "Set up job", CheckState.Succeeded, 1);
const failed: HostRunStep = RunSamples.step(2, "Test", CheckState.Failed, 1);
const alsoFailed: HostRunStep = RunSamples.step(3, "Report", CheckState.Failed, 1);
const cancelled: HostRunStep = RunSamples.step(2, "Test", CheckState.Neutral, 1, true);
const skipped: HostRunStep = RunSamples.step(4, "Upload", CheckState.Neutral);
const queued: HostRunStep = RunSamples.step(5, "Publish", CheckState.Queued);

describe("RunStepsChoice", () => {
  it("opens a failed job's first failed step, or its cancelled one when none is red, and nothing in any other job", () => {
    const jobs: readonly HostRunJob[] = [jobOf(CheckState.Failed, passed, failed, alsoFailed), jobOf(CheckState.Failed, passed, cancelled),
      jobOf(CheckState.Failed, passed), jobOf(CheckState.Succeeded, passed, failed), jobOf(CheckState.Running, passed)];

    expect(jobs.map(t => openOf(new RunStepsChoice(), t))).toEqual([[2], [2], [], [], []]);
  });

  it("keeps what the person opened and closed in a job, also when more steps fail later", () => {
    const job: HostRunJob = jobOf(CheckState.Failed, passed, failed);
    const closed: RunStepsChoice = new RunStepsChoice().turn(job, failed);
    const other: RunStepsChoice = closed.turn(job, passed);
    const later: HostRunJob = jobOf(CheckState.Failed, passed, failed, alsoFailed);

    expect([openOf(closed, job), openOf(other, job), openOf(other, later), openOf(other.turn(later, alsoFailed), later)]).toEqual([[], [1], [1], [1, 3]]);
  });

  it("opens no step that was skipped or hasn't begun", () => {
    expect([passed, failed, cancelled, skipped, queued].map(t => RunStepsChoice.canOpen(t))).toEqual([true, true, true, false, false]);
  });
});
