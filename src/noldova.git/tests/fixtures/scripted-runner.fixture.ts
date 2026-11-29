/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ProcessExit } from "@noldova/desktop.runtime";

import { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";

export class ScriptedRunnerFixture extends ProgramRunner {
  public failing: string | null = null;
  public failingCode: number = 1;
  public failingErrors: string = "scripted failure\n";
  public failingTruncated: boolean = false;
  public truncating: string | null = null;
  public throwing: readonly [string, Error] | null = null;
  public answering: readonly [string, string] | null = null;
  public starting: (command: string) => void = () => {};
  public finishing: (command: string) => void = () => {};

  public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
    const command = run.arguments.join(" ");
    this.starting(command);
    if (this.throwing !== null && command.includes(this.throwing[0]))
      throw this.throwing[1];
    if (this.failing !== null && command.includes(this.failing))
      return new ProgramResult(new ProcessExit(this.failingCode, null), Buffer.alloc(0), Buffer.from(this.failingErrors), this.failingTruncated);
    if (this.answering !== null && command.includes(this.answering[0]))
      return new ProgramResult(new ProcessExit(0, null), Buffer.from(this.answering[1]), Buffer.alloc(0), false);
    const result = await super.runAsync(run);
    this.finishing(command);
    if (this.truncating !== null && command.includes(this.truncating))
      return new ProgramResult(result.exit, result.output, result.errors, true);
    return result;
  }
}
