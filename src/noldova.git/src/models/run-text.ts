/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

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
