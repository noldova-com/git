/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";

import { Access } from "../enums/access.ts";
import { Resources } from "../resources.ts";
import type { ProgramResult } from "./program-result.ts";
import type { ProgramRun } from "./program-run.ts";

// One run of git that ended with an error, which may still be a normal answer: only the failure it leads to says.
export class FailedRun {
  public readonly run: ProgramRun;
  public readonly startedAt: Date;
  public readonly milliseconds: number;
  private readonly result: ProgramResult;

  public constructor(run: ProgramRun, result: ProgramResult, startedAt: Date, milliseconds: number) {
    this.run = run;
    this.result = result;
    this.startedAt = startedAt;
    this.milliseconds = milliseconds;
  }

  public get exitCode(): number | null {
    return this.result.exit.code;
  }

  public get isRead(): boolean {
    return this.run.access === Access.Read;
  }

  public hasPrinted(text: string): boolean {
    return this.result.errors.toString(Resources.utf8Encoding) === text || this.result.printed === text;
  }
}
