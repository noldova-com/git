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
  private static readonly SETTINGS: GitArguments = new GitArguments(Resources.hookSettingsArguments);
  private static readonly ENABLED: GitArguments = new GitArguments(Resources.hookEnabledArguments);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // Git writes each enabled as true or false itself, in a read of its own, since it would write an empty event as false too.
  public async readAsync(top: string, signal?: AbortSignal): Promise<ConfiguredHooks | null> {
    const [settings, enabled] = await Promise.all([
      this.runAsync(ConfiguredHooksReader.SETTINGS, top, signal), this.runAsync(ConfiguredHooksReader.ENABLED, top, signal)
    ]);
    return Object.isNull(settings) || Object.isNull(enabled) ? null : ConfiguredHooks.parse(settings + enabled);
  }

  private async runAsync(args: GitArguments, top: string, signal?: AbortSignal): Promise<string | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(args, top, ConfiguredHooksReader.LIMITS, signal));
    if ((result.exit.code !== 0 && result.exit.code !== Resources.configNotFoundExitCode) || result.isTruncated)
      return null;
    return result.output.toString(Resources.utf8Encoding);
  }
}
