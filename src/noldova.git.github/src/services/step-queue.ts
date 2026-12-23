/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { QueuedStep } from "../models/queued-step.ts";

export class StepQueue {
  private readonly waiting: QueuedStep[] = [];
  private isRunning: boolean = false;

  public addAsync<T>(isUrgent: () => boolean, stepAsync: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push(new QueuedStep(isUrgent, () => stepAsync().then(resolve, reject)));
      if (!this.isRunning)
        void this.runAsync();
    });
  }

  private async runAsync(): Promise<void> {
    this.isRunning = true;
    for (let next = this.take(); !Object.isUndefined(next); next = this.take())
      await next.runAsync();
    this.isRunning = false;
  }

  private take(): QueuedStep | undefined {
    return this.waiting.splice(Math.max(0, this.waiting.findIndex(t => t.isUrgent())), 1)[0];
  }
}
