/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class PushedMessagesReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.pushedMessagesOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, remote: string, branch: string, commit: string, signal?: AbortSignal): Promise<readonly string[] | null> {
    const gitArguments = new GitArguments([...Resources.pushedMessagesArguments, ...Resources.formatOtherRemoteBranches(remote, branch)], [commit]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushedMessagesReader.LIMITS, signal));
    if (result.exit.code !== 0 && !result.isTruncated) {
      const reading = new GitArguments(Resources.readCommitArguments, [`${commit}${Resources.commitPeel}`]);
      const held = await this.runner.runAsync(ProgramRun.readGit(reading, top, PushedMessagesReader.LIMITS, signal));
      if (held.exit.code === Resources.revisionMissingExitCode)
        return null;
      throw new GitFailedException(Resources.logCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    }
    return result.output.toString(Resources.utf8Encoding).split(Resources.recordSeparator).slice(0, -1);
  }
}
