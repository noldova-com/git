/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CheckState, HostActivityReference, HostPerson, HostReference, HostRun, HostRunDetail, HostRunJob, HostRunStep, ReferenceKind } from "@noldova/git.hosting.protocol";

export class RunSamples {
  public static readonly instance: string = "github.com/octocat/hello-world/7";
  public static readonly page: string = "https://github.com/octocat/hello-world/actions/runs/7";
  public static readonly reference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7");
  public static readonly start: number = 1_800_000_000_000;

  public static step(number: number, name: string, state: CheckState, seconds: number = 0, isCancelled: boolean = false): HostRunStep {
    const isTimed: boolean = state !== CheckState.Queued && (state !== CheckState.Neutral || isCancelled);
    return new HostRunStep(number, name, state, isCancelled, isTimed ? RunSamples.start : null,
      isTimed && state !== CheckState.Running ? RunSamples.start + seconds * 1_000 : null);
  }

  public static job(id: string, name: string, state: CheckState, seconds: number = 0, steps: readonly HostRunStep[] = [], isCancelled: boolean = false,
    url: string | null = `${RunSamples.page}/job/${id}`): HostRunJob {
    const isTimed: boolean = state !== CheckState.Queued && (state !== CheckState.Neutral || isCancelled);
    return new HostRunJob(id, name, state, isCancelled, url, isTimed ? RunSamples.start : null,
      isTimed && state !== CheckState.Running ? RunSamples.start + seconds * 1_000 : null, steps);
  }

  public static detail(state: CheckState, jobs: readonly HostRunJob[], pull: HostReference | null = null, author: HostPerson | null = null,
    isCancelled: boolean = false): HostRunDetail {
    const isOver: boolean = state !== CheckState.Queued && state !== CheckState.Running;
    return new HostRunDetail(new HostRun(RunSamples.reference, "Build and test", state, RunSamples.page, author, "feature/greeting",
      "1a23b651a23b651a23b651a23b651a23b651a23b", RunSamples.start, isOver ? RunSamples.start + 552_000 : null, 0, 0),
    "Greet by name", 128, 1, "pull_request", isCancelled, pull, jobs);
  }

  public static changeable(detail: HostRunDetail, attempt: number = detail.attempt): HostRunDetail {
    return new HostRunDetail(detail.run, detail.title, detail.number, attempt, detail.event, detail.isCancelled, detail.pullRequest, detail.jobs, true);
  }

  public static withoutCommit(detail: HostRunDetail): HostRunDetail {
    const run: HostRun = detail.run;
    return new HostRunDetail(new HostRun(run.reference, run.name, run.state, run.url, run.author, run.branch, null, run.startedAt, run.finishedAt, run.failed, run.passed),
      detail.title, detail.number, detail.attempt, detail.event, detail.isCancelled, detail.pullRequest, detail.jobs, detail.isChangeable);
  }

  public static failedRun(): HostRunDetail {
    return RunSamples.detail(CheckState.Failed, [
      RunSamples.job("1", "Build", CheckState.Succeeded, 160, [RunSamples.step(1, "Set up job", CheckState.Succeeded, 2)]),
      RunSamples.job("2", "Linux x64", CheckState.Succeeded, 182, [RunSamples.step(1, "Set up job", CheckState.Succeeded, 2)]),
      RunSamples.job("3", "Windows x64", CheckState.Failed, 258, [
        RunSamples.step(1, "Set up job", CheckState.Succeeded, 2),
        RunSamples.step(2, "Check out the revision", CheckState.Succeeded, 6),
        RunSamples.step(3, "Install the packages", CheckState.Succeeded, 64),
        RunSamples.step(4, "Test", CheckState.Failed, 178),
        RunSamples.step(5, "Upload the coverage", CheckState.Neutral),
        RunSamples.step(6, "Complete job", CheckState.Succeeded, 0)
      ]),
      RunSamples.job("4", "macOS arm64", CheckState.Succeeded, 351),
      RunSamples.job("5", "End-to-end test", CheckState.Neutral)
    ], new HostReference("git-github", "octocat", "hello-world", 42), new HostPerson("monalisa", null, null));
  }

  public static runningRun(): HostRunDetail {
    return RunSamples.detail(CheckState.Running, [
      RunSamples.job("1", "Build", CheckState.Succeeded, 160),
      RunSamples.job("3", "Windows x64", CheckState.Running, 0, [
        RunSamples.step(1, "Set up job", CheckState.Succeeded, 2),
        RunSamples.step(2, "Test", CheckState.Running),
        RunSamples.step(3, "Upload the coverage", CheckState.Queued)
      ]),
      RunSamples.job("5", "End-to-end test", CheckState.Queued)
    ], null, new HostPerson("monalisa", null, null));
  }
}
