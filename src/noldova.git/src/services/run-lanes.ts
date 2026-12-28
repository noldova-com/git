/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { RunYieldedException } from "../exceptions/run-yielded.exception.ts";
import { KeyQueue } from "./key-queue.ts";

// Runs one piece of work at a time in each lane. Work that yields, as the change monitor's, gives way to other work asked for in its lane, so a person's click waits for no
// check in the background.
export class RunLanes {
  private readonly queue: KeyQueue = new KeyQueue();
  private readonly yielding: Map<string, Set<AbortController>> = new Map();

  public async runAsync<T>(lane: string, yields: boolean, signal: AbortSignal | undefined, work: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    if (yields)
      return await this.runYieldingAsync(lane, signal, work);
    for (const controller of this.yielding.get(lane) ?? [])
      controller.abort(new RunYieldedException());
    return await this.queue.runAsync(lane, () => RunLanes.startAsync(signal, work));
  }

  private async runYieldingAsync<T>(lane: string, signal: AbortSignal | undefined, work: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const controllers = this.yielding.get(lane) ?? new Set<AbortController>();
    this.yielding.set(lane, controllers.add(controller));
    try {
      const stop = Object.isUndefined(signal) ? controller.signal : AbortSignal.any([signal, controller.signal]);
      return await this.queue.runAsync(lane, () => RunLanes.startAsync(stop, work));
    } finally {
      controllers.delete(controller);
      if (controllers.size === 0 && this.yielding.get(lane) === controllers)
        this.yielding.delete(lane);
    }
  }

  private static async startAsync<T>(signal: AbortSignal | undefined, work: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    signal?.throwIfAborted();
    return await work(signal);
  }
}
