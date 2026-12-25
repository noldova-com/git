/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CheckState, type HostRunDetail, RunAction, RunActionRequest } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { RunQuestion } from "../../../src/app/models/run-question.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

describe("RunQuestion", () => {
  it("offers the failed jobs, all jobs and the shown job of a failed run, each naming what runs again and the commit", () => {
    const detail: HostRunDetail = RunSamples.changeable(RunSamples.failedRun(), 2);
    const questions: readonly RunQuestion[] = RunQuestion.rerunsOf(detail, detail.jobs[0] ?? null);
    const warning: string = "If one of them publishes or deploys something, it does so again.";

    expect(questions.map(t => [t.label, t.title, t.text, t.warning, t.keepLabel, t.sendLabel])).toEqual([
      ["Re-run failed jobs", "Re-run the failed jobs?", "GitHub runs Windows x64 again, and the jobs that depend on it, on the same commit, 1a23b65.", warning, "Cancel", "Re-run"],
      ["Re-run all jobs", "Re-run all jobs?", "GitHub runs all jobs of Build and test #128 again, on the same commit, 1a23b65.", warning, "Cancel", "Re-run"],
      ["Re-run Build", "Re-run Build?", "GitHub runs Build again, and the jobs that depend on it, on the same commit, 1a23b65.", warning, "Cancel", "Re-run"]]);
    expect(questions.map(t => t.request.toJson())).toEqual([new RunActionRequest(RunSamples.reference, 2, RunAction.RerunFailedJobs).toJson(),
      new RunActionRequest(RunSamples.reference, 2, RunAction.RerunAllJobs).toJson(), new RunActionRequest(RunSamples.reference, 2, RunAction.RerunJob, "1").toJson()]);
  });

  it("leaves out the failed jobs of a run without one, and a shown job that never ran", () => {
    const skipped = RunSamples.job("5", "End-to-end test", CheckState.Neutral);
    const passed: HostRunDetail = RunSamples.detail(CheckState.Succeeded, [RunSamples.job("1", "Build", CheckState.Succeeded), skipped]);

    expect([RunQuestion.rerunsOf(passed, skipped), RunQuestion.rerunsOf(passed, null)].map(t => t.map(u => u.label))).toEqual([["Re-run all jobs"], ["Re-run all jobs"]]);
  });

  it("counts cancelled jobs in, names up to three jobs and counts more", () => {
    const cancelled = ["Linux x64", "macOS arm64", "Windows x64", "Windows arm64"].map((t, index) => RunSamples.job(`${index + 1}`, t, CheckState.Neutral, 5, [], true));
    const failed = RunSamples.job("9", "Lint", CheckState.Failed, 5);
    const runs: readonly HostRunDetail[] = [RunSamples.detail(CheckState.Neutral, cancelled.slice(0, 3), null, null, true),
      RunSamples.detail(CheckState.Failed, [failed, ...cancelled.slice(0, 1)]), RunSamples.detail(CheckState.Failed, [failed, ...cancelled])];

    expect(runs.map(t => RunQuestion.rerunsOf(t, cancelled[0] ?? null)).map(t => [t[0]?.title, t[0]?.text, t.at(-1)?.label])).toEqual([
      ["Re-run the cancelled jobs?", "GitHub runs Linux x64, macOS arm64 and Windows x64 again, and the jobs that depend on them, on the same commit, 1a23b65.", "Re-run Linux x64"],
      ["Re-run the failed jobs?", "GitHub runs Lint and Linux x64 again, and the jobs that depend on them, on the same commit, 1a23b65.", "Re-run Linux x64"],
      ["Re-run the failed jobs?", "GitHub runs 5 jobs again, and the jobs that depend on them, on the same commit, 1a23b65.", "Re-run Linux x64"]]);
  });

  it("asks whether to stop a run that goes, and names no commit GitHub didn't give", () => {
    const cancel: RunQuestion = RunQuestion.cancelOf(RunSamples.runningRun());
    const passed: HostRunDetail = RunSamples.withoutCommit(RunSamples.failedRun());

    expect([cancel.title, cancel.text, cancel.warning, cancel.keepLabel, cancel.sendLabel, cancel.request.toJson()]).toEqual(["Cancel this run?",
      "GitHub stops the jobs of Build and test #128 that still run or wait. What they already did stays.", null, "Keep running", "Cancel run",
      new RunActionRequest(RunSamples.reference, 1, RunAction.Cancel).toJson()]);
    expect(RunQuestion.rerunsOf(passed, null).at(-1)?.text).toBe("GitHub runs all jobs of Build and test #128 again, on the same commit.");
  });
});
