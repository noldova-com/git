/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class StepTimes {
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly label: () => string;
  private readonly steps: string[] = [];

  public constructor(now: () => number, log: (line: string) => void, label: () => string) {
    this.now = now;
    this.log = log;
    this.label = label;
  }

  public async timeAsync<T>(step: string, run: () => Promise<T>): Promise<T> {
    const start = this.now();
    try {
      return await run();
    } finally {
      this.steps.push(Resources.formatStepTime(step, Math.round(this.now() - start)));
    }
  }

  public write(): void {
    if (this.steps.length > 0)
      this.log(Resources.formatStepTimes(this.label(), this.steps));
  }
}
