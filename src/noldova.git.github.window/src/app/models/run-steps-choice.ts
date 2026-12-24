/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { CheckState, type HostRunJob, type HostRunStep } from "@noldova/git.hosting.protocol";

export class RunStepsChoice {
  private readonly turned: ReadonlyMap<string, ReadonlyMap<number, boolean>>;

  public constructor(turned: ReadonlyMap<string, ReadonlyMap<number, boolean>> = new Map()) {
    this.turned = turned;
  }

  public isOpen(job: HostRunJob, step: HostRunStep): boolean {
    const turned: ReadonlyMap<number, boolean> | undefined = this.turned.get(job.id);
    return RunStepsChoice.canOpen(step) && (Object.isUndefined(turned) ? RunStepsChoice.firstOf(job) === step.number : turned.get(step.number) ?? false);
  }

  public turn(job: HostRunJob, step: HostRunStep): RunStepsChoice {
    const open: ReadonlyMap<number, boolean> = new Map(job.steps.map(t => [t.number, this.isOpen(job, t) !== (t.number === step.number)]));
    return new RunStepsChoice(new Map([...this.turned, [job.id, open]]));
  }

  public static canOpen(step: HostRunStep): boolean {
    return step.state !== CheckState.Queued && !(step.state === CheckState.Neutral && !step.isCancelled);
  }

  private static firstOf(job: HostRunJob): number | null {
    if (job.state !== CheckState.Failed)
      return null;
    return (job.steps.find(t => t.state === CheckState.Failed) ?? job.steps.find(t => t.isCancelled))?.number ?? null;
  }
}
