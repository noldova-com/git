/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { ConfiguredHooks } from "../models/configured-hooks.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class ConfiguredHooksReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.hookSettingsArguments);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, signal?: AbortSignal): Promise<ConfiguredHooks | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(ConfiguredHooksReader.ARGUMENTS, top, ConfiguredHooksReader.LIMITS, signal));
    if ((result.exit.code !== 0 && result.exit.code !== Resources.configNotFoundExitCode) || result.isTruncated)
      return null;
    return ConfiguredHooks.parse(result.output.toString(Resources.utf8Encoding));
  }
}
