/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// What a failure is told with: the command whose output can be read, if any, and whether git failed at a read, so nothing the person asked for was tried.
import type { CommandRun } from "./command-run.ts";

// What one run of git printed that explains a failure, for the person who asks for its details.
export class RunText {
  public readonly run: CommandRun;
  public readonly text: string;

  public constructor(run: CommandRun, text: string) {
    this.run = run;
    this.text = text;
  }
}
