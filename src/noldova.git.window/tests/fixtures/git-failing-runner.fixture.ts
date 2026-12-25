/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type IBackgroundJob, type IBackgroundRunner, SlicedRunner } from "@noldova/code.editor";
import type { CancellationToken } from "@noldova/context.threading";

export class GitFailingRunner implements IBackgroundRunner {
  public isFailing: boolean = false;
  private readonly runner: SlicedRunner = new SlicedRunner();

  public async runAsync<TInput, TOutput>(job: IBackgroundJob<TInput, TOutput>, input: TInput, cancellationToken?: CancellationToken): Promise<TOutput> {
    if (this.isFailing)
      throw new Error("The comparison failed.");
    return await this.runner.runAsync(job, input, cancellationToken);
  }
}
