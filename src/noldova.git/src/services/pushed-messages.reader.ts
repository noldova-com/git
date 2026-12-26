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

  public async readAsync(top: string, remote: string, remoteBranch: string, commit: string, signal?: AbortSignal): Promise<readonly string[] | null> {
    const gitArguments = new GitArguments([...Resources.pushedMessagesArguments, ...Resources.formatOtherRemoteBranches(remote, remoteBranch)],
      [commit, Resources.endOfRevisions]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushedMessagesReader.LIMITS, signal));
    if (result.exit.code !== 0 && !result.isTruncated)
      throw new GitFailedException(Resources.revListCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const messages = result.output.toString(Resources.utf8Encoding).split(Resources.pushedMessageEnd).slice(0, -1);
    return messages.length > 0 || await this.isHeldAsync(top, commit, signal) ? messages : null;
  }

  private async isHeldAsync(top: string, commit: string, signal?: AbortSignal): Promise<boolean> {
    const run = ProgramRun.readGit(new GitArguments(Resources.heldCommitArguments), top, PushedMessagesReader.LIMITS, signal);
    const result = await this.runner.runAsync(run.withInput(Buffer.from(`${commit}\n`, Resources.utf8Encoding)));
    return result.output.length > 0;
  }
}
