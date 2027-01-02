/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Access } from "../../src/enums/access.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { WriteGuard } from "../../src/services/write-guard.ts";
import type { SettingsAnswers } from "./settings-answers.fixture.ts";

// Runs a step as a write is given to git, once the writer has read all it reads, or around one of git's answers, or answers a run in git's place, a write after the same last comparison git starts after.
export class SteppedRunner extends ProgramRunner {
  public onWrite: ((count: number) => Promise<unknown>) | null = null;
  public onAsked: ((run: ProgramRun) => Promise<unknown>) | null = null;
  public onAnswered: ((run: ProgramRun) => Promise<unknown>) | null = null;
  public answer: ((run: ProgramRun) => ProgramResult | null) | null = null;
  public given: readonly string[][] = [];
  public knownSettings: SettingsAnswers | null = null;

  public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
    if (run.access === Access.Write) {
      this.given = [...this.given, [...run.arguments]];
      await this.onWrite?.(this.given.length);
    } else
      await this.onAsked?.(run);
    const answer = this.answer?.(run) ?? null;
    if (!Object.isNull(answer) && run.access === Access.Write)
      await WriteGuard.requireAsync(run.compare, run.isPreparing);
    const askAsync = (): Promise<ProgramResult> => super.runAsync(run);
    const result = answer ?? await (this.knownSettings?.answerAsync(run, askAsync) ?? askAsync());
    await this.onAnswered?.(run);
    return result;
  }

  public restart(): void {
    this.given = [];
  }
}
