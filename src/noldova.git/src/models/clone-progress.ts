/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { ClonePhase } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { PhaseStep } from "./phase-step.ts";

export class CloneProgress {
  private static readonly PHASES: ReadonlyMap<string, ClonePhase> = new Map([
    [Resources.receivingPhase, ClonePhase.Receiving],
    [Resources.resolvingPhase, ClonePhase.Resolving],
    [Resources.checkingOutPhase, ClonePhase.CheckingOut]
  ]);
  private readonly publish: (phase: ClonePhase, percent: number) => void;
  private readonly now: () => number;
  private readonly decoder: TextDecoder = new TextDecoder();
  private pending: string = "";
  private kept: string = "";
  private last: PhaseStep | null = null;

  public constructor(publish: (phase: ClonePhase, percent: number) => void, now: () => number = () => Date.now()) {
    this.publish = publish;
    this.now = now;
  }

  public get errors(): string {
    return this.kept + this.pending;
  }

  public write(chunk: Buffer): void {
    const text = this.pending + this.decoder.decode(chunk, { stream: true });
    const end = Math.max(text.lastIndexOf(Resources.carriageReturn), text.lastIndexOf(Resources.lineEnd)) + 1;
    this.pending = text.slice(end);
    for (const line of text.slice(0, end).split(Resources.progressLineEndPattern))
      this.read(line);
  }

  private read(line: string): void {
    const match = Resources.progressPattern.exec(line);
    const phase = CloneProgress.PHASES.get(match?.groups?.[Resources.phaseGroup] ?? "");
    if (Object.isNull(match) || Object.isUndefined(phase)) {
      if (line.length > 0)
        this.keep(line);
      return;
    }
    const percent = Math.min(Resources.wholePercent, Number(match.groups?.[Resources.percentGroup]));
    const at = this.now();
    const last = this.last;
    if (!Object.isNull(last) && last.phase === phase && (last.percent === percent || (percent < Resources.wholePercent && at - last.at < Resources.progressMilliseconds)))
      return;
    this.last = new PhaseStep(phase, percent, at);
    this.publish(phase, percent);
  }

  private keep(line: string): void {
    this.kept = (this.kept + line + Resources.lineEnd).slice(-Resources.errorsOutputBytes);
  }
}
