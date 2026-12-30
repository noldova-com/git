/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";

import { GitPushDestination, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class PushDestinationReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // Git names every address it would push to, after pushurl, insteadOf and pushInsteadOf. They may hold a password, so only their hash leaves.
  public async readAsync(top: string, remote: string, signal?: AbortSignal): Promise<GitPushDestination> {
    const gitArguments = new GitArguments([...Resources.pushUrlsArguments, remote]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushDestinationReader.LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return new GitPushDestination(createHash(Resources.digestAlgorithm)
      .update(remote).update(Resources.recordSeparator).update(result.output).digest(Resources.hexEncoding));
  }
}
