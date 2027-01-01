/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ProcessExit } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";
import { CapturedOutput } from "./captured-output.ts";

export class ProgramResult {
  public readonly exit: ProcessExit;
  public readonly output: Buffer;
  public readonly errors: Buffer;
  public readonly isTruncated: boolean;

  public constructor(exit: ProcessExit, output: Buffer, errors: Buffer, isTruncated: boolean) {
    this.exit = exit;
    this.output = output;
    this.errors = errors;
    this.isTruncated = isTruncated;
  }

  // The output and then the errors, which never share a line.
  public get printed(): string {
    const output = new CapturedOutput(this.output, this.isTruncated).lines.toString(Resources.utf8Encoding);
    const end = output.length === 0 || output.endsWith(Resources.lineEnd) ? "" : Resources.lineEnd;
    return `${output}${end}${this.errors.toString(Resources.utf8Encoding)}`;
  }
}
