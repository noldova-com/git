/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { ProcessExit } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { CapturedOutput } from "./captured-output.ts";
import type { CommandRun } from "./command-run.ts";
import { RunText } from "./run-text.ts";
import { UntrustedText } from "./untrusted-text.ts";

export class ProgramResult {
  public readonly exit: ProcessExit;
  public readonly output: Buffer;
  public readonly errors: Buffer;
  public readonly isTruncated: boolean;
  // The run it is of, or null when no command ran.
  public readonly run: CommandRun | null;

  public constructor(exit: ProcessExit, output: Buffer, errors: Buffer, isTruncated: boolean, run: CommandRun | null = null) {
    this.exit = exit;
    this.output = output;
    this.errors = errors;
    this.isTruncated = isTruncated;
    this.run = run;
  }

  // What it printed as its errors, for the failure it leads to.
  public get errorText(): UntrustedText {
    return this.toText(this.errors.toString(Resources.utf8Encoding));
  }

  // A text taken from what it printed, for the failure it leads to, and what the person reads of the run when that is more.
  public toText(text: string, details: string = text): UntrustedText {
    return new UntrustedText(text, UntrustedSource.Repository, Object.isNull(this.run) ? [] : [new RunText(this.run, details)]);
  }

  public loggedAs(id: string): ProgramResult {
    return new ProgramResult(this.exit, this.output, this.errors, this.isTruncated, this.run?.loggedAs(id) ?? null);
  }

  // The output and then the errors, which never share a line.
  public get printed(): string {
    const output = new CapturedOutput(this.output, this.isTruncated).lines.toString(Resources.utf8Encoding);
    const end = output.length === 0 || output.endsWith(Resources.lineEnd) ? "" : Resources.lineEnd;
    return `${output}${end}${this.errors.toString(Resources.utf8Encoding)}`;
  }
}
