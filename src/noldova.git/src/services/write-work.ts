/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import { Failure, FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { type IRuntimePartContext, MethodFailureException, type WorkItem } from "@noldova/desktop.runtime";

import { GitStoppingException } from "../exceptions/git-stopping.exception.ts";
import { WriteUnnamedException } from "../exceptions/write-unnamed.exception.ts";
import { Resources } from "../resources.ts";

export class WriteWork {
  private readonly context: IRuntimePartContext;
  private readonly items: Set<WorkItem> = new Set();
  private readonly running: Set<Promise<unknown>> = new Set();
  private isStopping: boolean = false;

  public constructor(context: IRuntimePartContext) {
    this.context = context;
  }

  public async runAsync<T>(method: string, folder: string, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.isStopping)
      throw new GitStoppingException();
    const action: string | undefined = Resources.writeWorks[method];
    if (Object.isUndefined(action))
      throw new WriteUnnamedException(method);
    const item: WorkItem = this.context.beginWork(Resources.formatWriteWork(action, path.basename(folder)));
    this.items.add(item);
    const stopped: AbortController = new AbortController();
    item.signal.addEventListener("abort", () => stopped.abort(new MethodFailureException(new Failure(DesktopCode.Cancelled, Resources.writeStopped))));
    let running: Promise<T> | null = null;
    try {
      running = work(Object.isUndefined(signal) ? stopped.signal : AbortSignal.any([signal, stopped.signal]));
      this.running.add(running);
      return await running;
    }
    finally {
      if (!Object.isNull(running))
        this.running.delete(running);
      this.items.delete(item);
      item[Symbol.dispose]();
    }
  }

  public async stopAsync(): Promise<void> {
    this.isStopping = true;
    for (const item of this.items)
      item.cancel();
    await Promise.allSettled([...this.running]);
  }
}
