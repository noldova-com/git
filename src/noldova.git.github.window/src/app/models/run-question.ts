/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { CheckState, type HostRunDetail, type HostRunJob, RunAction, RunActionRequest } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class RunQuestion {
  public readonly request: RunActionRequest;
  public readonly label: string;
  public readonly title: string;
  public readonly text: string;
  public readonly warning: string | null;
  public readonly keepLabel: string;
  public readonly sendLabel: string;

  private constructor(request: RunActionRequest, label: string, title: string, text: string, warning: string | null, keepLabel: string, sendLabel: string) {
    this.request = request;
    this.label = label;
    this.title = title;
    this.text = text;
    this.warning = warning;
    this.keepLabel = keepLabel;
    this.sendLabel = sendLabel;
  }

  public static cancelOf(detail: HostRunDetail): RunQuestion {
    return new RunQuestion(new RunActionRequest(detail.run.reference, detail.attempt, RunAction.Cancel), Resources.cancelRunAction, Resources.cancelRunTitle,
      Resources.formatCancelRun(Resources.formatRunTitle(detail.run.name, detail.number)), null, Resources.keepRunningAction, Resources.cancelRunAction);
  }

  public static rerunsOf(detail: HostRunDetail, shown: HostRunJob | null): readonly RunQuestion[] {
    const failed: readonly HostRunJob[] = detail.jobs.filter(t => t.state === CheckState.Failed);
    const unpassed: readonly HostRunJob[] = detail.jobs.filter(t => t.state === CheckState.Failed || t.isCancelled);
    const questions: RunQuestion[] = [];
    if (unpassed.length > 0) {
      const jobs: string = Resources.formatUnpassedJobs(failed.length > 0);
      questions.push(RunQuestion.rerunOf(detail, RunAction.RerunFailedJobs, null, Resources.formatRerun(jobs), Resources.formatRerunTitle(Resources.formatThe(jobs)),
        Resources.formatRerunJobs(unpassed.map(t => t.name))));
    }
    questions.push(RunQuestion.rerunOf(detail, RunAction.RerunAllJobs, null, Resources.formatRerun(Resources.allJobs), Resources.formatRerunTitle(Resources.allJobs),
      Resources.formatRerunAll(Resources.formatRunTitle(detail.run.name, detail.number))));
    if (!Object.isNull(shown) && (shown.state !== CheckState.Neutral || shown.isCancelled))
      questions.push(RunQuestion.rerunOf(detail, RunAction.RerunJob, shown.id, Resources.formatRerun(shown.name), Resources.formatRerunTitle(shown.name),
        Resources.formatRerunJobs([shown.name])));
    return questions;
  }

  private static rerunOf(detail: HostRunDetail, action: RunAction, job: string | null, label: string, title: string, what: string): RunQuestion {
    return new RunQuestion(new RunActionRequest(detail.run.reference, detail.attempt, action, job), label, title,
      Resources.formatOnCommit(what, detail.run.commit), Resources.rerunWarning, Resources.cancelLabel, Resources.rerunAction);
  }
}
