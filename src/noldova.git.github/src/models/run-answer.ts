/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { CheckState, type HostReference, type HostRun, HostRunDetail, HostRunJob, HostRunStep } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import { CheckRunState } from "./check-run-state.ts";
import type { GitHubRepository } from "./github-repository.ts";

export class RunAnswer {
  private static readonly unfinished: readonly CheckState[] = [CheckState.Queued, CheckState.Running];

  public static detailOf(run: HostRun, read: JsonReader, jobs: readonly JsonReader[], repository: GitHubRepository, isChangeable: boolean): HostRunDetail {
    const title: string = read.readString(Resources.displayTitleField);
    return new HostRunDetail(run, title.trim().length === 0 ? run.name : title, read.readInteger(Resources.runNumberField),
      read.readInteger(Resources.runAttemptField), read.readString(Resources.eventField), RunAnswer.isCancelled(read, run.state),
      RunAnswer.pullRequestOf(read, repository), jobs.map(t => RunAnswer.jobOf(t)), isChangeable);
  }

  public static isChangeable(repository: JsonReader): boolean {
    return repository.hasField(Resources.permissionsField) && repository.readObject(Resources.permissionsField).readBoolean(Resources.pushField)
      && !repository.readBoolean(Resources.archivedField);
  }

  public static isEnded(run: JsonReader): boolean {
    return run.readString(Resources.statusField).toLowerCase() === Resources.completedCheckStatus;
  }

  private static pullRequestOf(read: JsonReader, repository: GitHubRepository): HostReference | null {
    const named: readonly JsonReader[] = Object.isNull(read.readValue(Resources.runPullRequestsField)) ? [] : read.readObjectArray(Resources.runPullRequestsField);
    const own: readonly number[] = named.filter(t => RunAnswer.isOf(t, repository)).map(t => t.readInteger(Resources.numberField));
    const number: number | undefined = own[0];
    return Object.isUndefined(number) || own.length > 1 ? null : repository.referenceOf(number);
  }

  private static isOf(pull: JsonReader, repository: GitHubRepository): boolean {
    const address: string = Resources.formatApiUrl(repository.host) + repository.pathOf(Resources.formatPullPath(pull.readInteger(Resources.numberField)));
    return pull.readString(Resources.apiAddressField).toLowerCase() === address.toLowerCase();
  }

  private static jobOf(job: JsonReader): HostRunJob {
    const state: CheckState = CheckRunState.of(job);
    const id: string = `${job.readInteger(Resources.idField)}`;
    const name: string = job.readString(Resources.nameField);
    const isEnded: boolean = !RunAnswer.unfinished.includes(state);
    const startedAt: number | null = RunAnswer.startOf(job, state);
    return new HostRunJob(id, name.trim().length === 0 ? id : name, state, RunAnswer.isCancelled(job, state), job.readNullableString(Resources.htmlUrlField),
      startedAt, RunAnswer.endOf(job, state, startedAt), job.readObjectArray(Resources.stepsField).map(t => RunAnswer.stepOf(t, isEnded)));
  }

  private static stepOf(step: JsonReader, isJobEnded: boolean): HostRunStep {
    const read: CheckState = CheckRunState.of(step);
    const isLeft: boolean = isJobEnded && RunAnswer.unfinished.includes(read);
    const state: CheckState = isLeft ? CheckState.Neutral : read;
    const number: number = step.readInteger(Resources.numberField);
    const name: string = step.readString(Resources.nameField);
    const startedAt: number | null = RunAnswer.startOf(step, read);
    return new HostRunStep(number, name.trim().length === 0 ? Resources.formatStepName(number) : name, state,
      isLeft ? read === CheckState.Running : RunAnswer.isCancelled(step, state), startedAt, RunAnswer.endOf(step, state, startedAt));
  }

  private static isCancelled(read: JsonReader, state: CheckState): boolean {
    return state === CheckState.Neutral && read.readString(Resources.conclusionField).toLowerCase() === Resources.cancelledConclusion;
  }

  private static startOf(read: JsonReader, state: CheckState): number | null {
    const startedAt: string | null = read.readNullableString(Resources.startedAtField);
    return state === CheckState.Queued || Object.isNull(startedAt) ? null : Date.parse(startedAt);
  }

  private static endOf(read: JsonReader, state: CheckState, startedAt: number | null): number | null {
    const completedAt: string | null = read.readNullableString(Resources.completedAtField);
    return RunAnswer.unfinished.includes(state) || Object.isNull(completedAt) ? null : Math.max(startedAt ?? 0, Date.parse(completedAt));
  }
}
