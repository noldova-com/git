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

// The last comparison of a write, in one place: everything that takes time comes before it, and git starts, or the file changes, right after it. The program runner asks
// it before each run of git that changes the repository, whichever writer starts it, and a writer that changes files itself asks it right before that. Whatever moved
// or can't be read refuses the write. Other writes that run at the same time have their own.
export class WriteGuard {
  private static readonly current: AsyncLocalStorage<WriteGuard> = new AsyncLocalStorage();
  private readonly requireSeen: () => Promise<void>;
  private readonly requireBase: (withOperation: boolean) => Promise<void>;
  private readonly requireBound: () => Promise<void>;
  private readonly onPassed: () => void;
  private hasPassed: boolean = false;

  // `requireSeen` compares what the person saw, which the write itself changes, so only until its first change; `requireBase` compares the part of it a write of several
  // runs may leave as it was, for those that do. `onPassed` runs once, right before the write's first change.
  private constructor(requireSeen: () => Promise<void>, requireBase: (withOperation: boolean) => Promise<void>, requireBound: () => Promise<void>, onPassed: () => void) {
    this.requireSeen = requireSeen;
    this.requireBase = requireBase;
    this.requireBound = requireBound;
    this.onPassed = onPassed;
  }

  public static async runAsync(requireSeen: () => Promise<void>, requireBase: (withOperation: boolean) => Promise<void>, requireBound: () => Promise<void>,
    onPassed: () => void, work: () => Promise<void>): Promise<void> {
    const guard = new WriteGuard(requireSeen, requireBase, requireBound, onPassed);
    await WriteGuard.current.run(guard, work);
    // A write that found nothing to change may have looked for it in another repository.
    if (!guard.hasPassed)
      await requireBound();
  }

  // `compare` is what this one change compares besides, as the file it stages, and comes last, since most of it is what git takes no expected value of.
  // A run that only prepares a later one changes nothing the person sees, so the write still counts as not begun after it.
  public static async requireAsync(compare: (() => Promise<void>) | null = null, isPreparing: boolean = false): Promise<void> {
    const guard = WriteGuard.current.getStore();
    if (Object.isUndefined(guard))
      await compare?.();
    else
      await guard.passAsync(compare, isPreparing);
  }

  // For a later run of a write whose earlier ones left the branch, its commit and the operation in progress as the person saw them, or only the first two.
  public static async requireBaseAsync(withOperation: boolean = true): Promise<void> {
    await WriteGuard.current.getStore()?.requireBase(withOperation);
  }

  private async passAsync(compare: (() => Promise<void>) | null, isPreparing: boolean): Promise<void> {
    if (this.hasPassed)
      await this.requireStillBoundAsync();
    else {
      await this.requireSeen();
      await this.requireBound();
    }
    await compare?.();
    if (this.hasPassed || isPreparing)
      return;
    this.hasPassed = true;
    this.onPassed();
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
