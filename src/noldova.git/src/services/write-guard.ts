/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import "@noldova/context.core";

import { RepositoryMovedException } from "../exceptions/repository-moved.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";

// The last comparison of a write, in one place: everything that takes time comes before it, and git starts, or the file changes, right after it. The program runner asks
// it before each run of git that changes the repository, whichever writer starts it, and a writer that changes files itself asks it right before that. Whatever moved
// or can't be read refuses the write. Other writes that run at the same time have their own.
export class WriteGuard {
  private static readonly current: AsyncLocalStorage<WriteGuard> = new AsyncLocalStorage();
  private readonly requireSeen: () => Promise<void>;
  private readonly requireBound: () => Promise<void>;
  private readonly onPassed: () => void;
  private hasPassed: boolean = false;

  // `requireSeen` compares what the person saw, which the write itself changes, so only the first time. `onPassed` runs once, right before the write's first change.
  private constructor(requireSeen: () => Promise<void>, requireBound: () => Promise<void>, onPassed: () => void) {
    this.requireSeen = requireSeen;
    this.requireBound = requireBound;
    this.onPassed = onPassed;
  }

  public static async runAsync(requireSeen: () => Promise<void>, requireBound: () => Promise<void>, onPassed: () => void, work: () => Promise<void>): Promise<void> {
    await WriteGuard.current.run(new WriteGuard(requireSeen, requireBound, onPassed), work);
  }

  // `compare` is what this one change compares besides, as the file it stages, and comes last, since most of it is what git takes no expected value of.
  public static async requireAsync(compare: (() => Promise<void>) | null = null): Promise<void> {
    const guard = WriteGuard.current.getStore();
    if (Object.isUndefined(guard))
      await compare?.();
    else
      await guard.passAsync(compare);
  }

  private async passAsync(compare: (() => Promise<void>) | null): Promise<void> {
    if (this.hasPassed)
      await this.requireStillBoundAsync();
    else {
      await this.requireFirstAsync();
      await this.requireBound();
    }
    await compare?.();
    if (this.hasPassed)
      return;
    this.hasPassed = true;
    this.onPassed();
  }

  // What can't be read is mostly so since another repository, or none, is in the folder by now, which then is the failure.
  private async requireFirstAsync(): Promise<void> {
    try {
      await this.requireSeen();
    } catch (error) {
      if (!(error instanceof StatusMovedException))
        await this.requireBound();
      throw error;
    }
  }

  // Once a part of the write went through, the failure says that it stopped there rather than that nothing was written.
  private async requireStillBoundAsync(): Promise<void> {
    try {
      await this.requireBound();
    } catch (error) {
      throw error instanceof RepositoryMovedException ? new RepositoryMovedException(error.folder, true) : error;
    }
  }
}
