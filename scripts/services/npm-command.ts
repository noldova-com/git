/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { NpmUnavailableException } from "../exceptions/npm-unavailable.exception.ts";
import type { ProcessResult } from "../models/process-result.ts";
import { Resources } from "../resources.ts";
import type { ProcessRunner } from "./process-runner.ts";

export class NpmCommand {
  private readonly runner: ProcessRunner;
  private readonly environment: NodeJS.ProcessEnv;

  public constructor(runner: ProcessRunner, environment: NodeJS.ProcessEnv) {
    this.runner = runner;
    this.environment = environment;
  }

  public async runAsync(npmArguments: readonly string[], directory: string): Promise<ProcessResult> {
    const npm = this.environment[Resources.npmPathVariable];
    if (Object.isUndefined(npm) || npm.length === 0)
      throw new NpmUnavailableException();
    return this.runner.captureAsync(process.execPath, [npm, ...npmArguments], directory, Resources.npmTimeoutMilliseconds);
  }
}
