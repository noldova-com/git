/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type IBackgroundJob, type IBackgroundRunner, SlicedRunner } from "@noldova/code.editor";
import "@noldova/context.core";
import type { CancellationToken } from "@noldova/context.threading";

export class GitHeldRunner implements IBackgroundRunner {
  private readonly runner: SlicedRunner = new SlicedRunner();
  private released: Promise<void> = Promise.resolve();
  private release: (() => void) | null = null;

  public constructor() {
    this.hold();
  }

  // Keeps back the runs started from now on, until the release.
  public hold(): void {
    this.released = new Promise<void>(resolve => {
      this.release = resolve;
    });
  }

  public async runAsync<TInput, TOutput>(job: IBackgroundJob<TInput, TOutput>, input: TInput, cancellationToken?: CancellationToken): Promise<TOutput> {
    await this.released;
    return await this.runner.runAsync(job, input, cancellationToken);
  }

  public releaseAll(): void {
    if (!Object.isNull(this.release))
      this.release();
  }
}
