/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

// The settings the repository's own configuration holds for one branch, such as its upstream, each by its key with its value, in the file's order.
export class BranchSettingsReader {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.branchSettingsArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, branch: string, signal?: AbortSignal): Promise<readonly string[]> {
    const result = await this.runner.runAsync(ProgramRun.readGit(BranchSettingsReader.ARGUMENTS, top, BranchSettingsReader.LIMITS, signal));
    if (result.exit.code === Resources.configNotFoundExitCode)
      return [];
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.configCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const prefix = `${Resources.formatBranchSettings(branch)}${Resources.settingsKeySeparator}`;
    return result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter)
      .filter(t => t.startsWith(prefix) && !t.slice(prefix.length).split(Resources.lineEnd, 1).join("").includes(Resources.settingsKeySeparator));
  }
}
