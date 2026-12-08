/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { StepTimes } from "./step-times.ts";

export class StepLog {
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  public constructor(now: () => number, log: (line: string) => void) {
    this.now = now;
    this.log = log;
  }

  public start(label: () => string): StepTimes {
    return new StepTimes(this.now, this.log, label);
  }
}
