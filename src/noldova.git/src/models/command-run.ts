/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Access } from "../enums/access.ts";
import type { ProgramRun } from "./program-run.ts";

// One run of git as it went: its command, when it started, how long it took and how it ended, and its id in the command log when it was logged.
export class CommandRun {
  public readonly run: ProgramRun;
  public readonly startedAt: Date;
  public readonly milliseconds: number;
  public readonly exitCode: number | null;
  public readonly id: string | null;

  public constructor(run: ProgramRun, startedAt: Date, milliseconds: number, exitCode: number | null, id: string | null = null) {
    this.run = run;
    this.startedAt = startedAt;
    this.milliseconds = milliseconds;
    this.exitCode = exitCode;
    this.id = id;
  }

  public get isRead(): boolean {
    return this.run.access !== Access.Write;
  }

  public loggedAs(id: string): CommandRun {
    return new CommandRun(this.run, this.startedAt, this.milliseconds, this.exitCode, id);
  }
}
