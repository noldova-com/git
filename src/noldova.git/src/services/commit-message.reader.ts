/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitCommitMessage, UntrustedSource } from "@noldova/git.protocol";

import { CommitMessageTooLongException } from "../exceptions/commit-message-too-long.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class CommitMessageReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.commitMessageBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, id: string, signal?: AbortSignal): Promise<GitCommitMessage> {
    const run = ProgramRun.readGit(new GitArguments(Resources.commitMessageArguments).withRevisions([id]), top, CommitMessageReader.LIMITS, signal);
    const result = await this.runner.runAsync(run);
    if (result.isTruncated)
      throw new CommitMessageTooLongException();
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.logCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return new GitCommitMessage(id, result.output.toString(Resources.utf8Encoding).trimEnd());
  }
}
