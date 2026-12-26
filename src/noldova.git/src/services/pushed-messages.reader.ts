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
    const gitArguments = new GitArguments([...Resources.pushedMessagesArguments, ...Resources.formatOtherRemoteBranches(remote, branch)],
      [commit, Resources.endOfRevisions]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushedMessagesReader.LIMITS, signal));
    const messages = result.output.toString(Resources.utf8Encoding).split(Resources.pushedMessageEnd);
    const missing = messages.pop();
    if (result.isTruncated || result.exit.code === 0 && missing === String.empty)
      return messages;
    if (await this.isHeldAsync(top, commit, signal))
      throw PushedMessagesReader.failureOf(result.exit.code === 0 ? Resources.formatMissingObjects(String(missing)) : result.errors.toString(Resources.utf8Encoding));
    return null;
  }

  private async isHeldAsync(top: string, commit: string, signal?: AbortSignal): Promise<boolean> {
    const run = ProgramRun.readGit(new GitArguments(Resources.heldCommitArguments), top, PushedMessagesReader.LIMITS, signal);
    const result = await this.runner.runAsync(run.withInput(Buffer.from(`${commit}\n`, Resources.utf8Encoding)));
    if (result.exit.code !== 0)
      throw PushedMessagesReader.failureOf(result.errors.toString(Resources.utf8Encoding));
    return result.output.length > 0;
  }

  private static failureOf(text: string): GitFailedException {
    return new GitFailedException(Resources.revListCommand, { text, source: UntrustedSource.Repository });
  }
}
