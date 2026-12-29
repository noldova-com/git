/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { ContentNotLoadedException } from "../exceptions/content-not-loaded.exception.ts";
import { ContentRefusedException } from "../exceptions/content-refused.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { HostUnreachableException } from "../exceptions/host-unreachable.exception.ts";
import { RepositoryNotFoundException } from "../exceptions/repository-not-found.exception.ts";
import type { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import { FetchWriter } from "./fetch.writer.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Runs a read that git may load what a partial clone left out for. Its output past the limit is cut: by then git has loaded what it reads.
export class ContentLoader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.diffOutputBytes, Resources.longWriteMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async runAsync(gitArguments: GitArguments, top: string, signal?: AbortSignal): Promise<ProgramResult> {
    const result = await this.runner.runAsync(ProgramRun.loadGit(gitArguments, top, ContentLoader.LIMITS, signal));
    if (result.exit.code !== 0 && !result.isTruncated)
      throw ContentLoader.failureOf(result);
    return result;
  }

  private static failureOf(result: ProgramResult): GitFailureException {
    const failure = FetchWriter.failureOf(result);
    if (!(failure instanceof GitFailedException))
      return failure;
    const { output } = failure;
    if (Resources.repositoryNotFoundPattern.test(output.text))
      return new RepositoryNotFoundException(output);
    if (Resources.hostUnreachablePattern.test(output.text))
      return new HostUnreachableException(output);
    return Resources.contentRefusedPattern.test(output.text) ? new ContentRefusedException(output) : new ContentNotLoadedException(output);
  }
}
