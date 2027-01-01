/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { AsyncLocalStorage } from "node:async_hooks";

import "@noldova/context.core";

import type { FailedRun } from "../models/failed-run.ts";
import type { ProgramRun } from "../models/program-run.ts";

// The runs of git that ended with an error during one piece of work, so its failure is told with the very command that failed. Other work that runs at the same time
// has its own.
export class FailedRuns {
  private static readonly current: AsyncLocalStorage<FailedRuns> = new AsyncLocalStorage();
  private readonly runs: FailedRun[] = [];
  private readonly ids: Map<ProgramRun, string> = new Map();

  public static async runAsync<T>(work: (runs: FailedRuns) => Promise<T>): Promise<T> {
    const runs = new FailedRuns();
    return await FailedRuns.current.run(runs, async () => await work(runs));
  }

  public static add(run: FailedRun): void {
    FailedRuns.current.getStore()?.runs.push(run);
  }

  public static setLogged(run: ProgramRun, id: string): void {
    FailedRuns.current.getStore()?.ids.set(run, id);
  }

  // The run that printed the failure's text, or, when the writer put the text together itself, the last one that changes something.
  public find(text: string): FailedRun | null {
    return this.runs.findLast(t => t.hasPrinted(text)) ?? this.runs.findLast(t => !t.isRead) ?? null;
  }

  public idOf(run: FailedRun): string | null {
    return this.ids.get(run.run) ?? null;
  }
}
