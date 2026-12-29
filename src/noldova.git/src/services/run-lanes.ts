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
      return await this.runYieldingAsync(lane, signal, () => Promise.resolve(), (_, stop) => work(stop));
    this.stopYielding(lane);
    return await this.queue.runAsync(lane, () => RunLanes.startAsync(signal, work));
  }

  // Runs work with what it prepares outside the lane, beside the lane's other work. Yielding work gives way from the start of its preparation, and to other work from the
  // start of that one's.
  public async runPreparedAsync<TPrepared, T>(lane: string, yields: boolean, signal: AbortSignal | undefined, prepare: (signal: AbortSignal | undefined) => Promise<TPrepared>,
    work: (prepared: TPrepared, signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    if (yields)
      return await this.runYieldingAsync(lane, signal, prepare, work);
    this.stopYielding(lane);
    const prepared = await prepare(signal);
    this.stopYielding(lane);
    return await this.queue.runAsync(lane, () => RunLanes.startAsync(signal, stop => work(prepared, stop)));
  }

  private stopYielding(lane: string): void {
    for (const controller of this.yielding.get(lane) ?? [])
      controller.abort(new RunYieldedException());
  }

  private async runYieldingAsync<TPrepared, T>(lane: string, signal: AbortSignal | undefined, prepare: (signal: AbortSignal | undefined) => Promise<TPrepared>,
    work: (prepared: TPrepared, signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const controllers = this.yielding.get(lane) ?? new Set<AbortController>();
    this.yielding.set(lane, controllers.add(controller));
    try {
      const stop = Object.isUndefined(signal) ? controller.signal : AbortSignal.any([signal, controller.signal]);
      const prepared = await RunLanes.startAsync(stop, prepare);
      return await this.queue.runAsync(lane, () => RunLanes.startAsync(stop, t => work(prepared, t)));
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
