/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class IndexGitlinks {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.stageIndexArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.indexOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // Whether the index records a gitlink, an embedded repository whose head moves in a git folder of its own, with or without a .gitmodules
  // entry; true as well when the index can't be listed whole, so a caller that relies on there being none reads again instead.
  public async hasAsync(top: string, signal?: AbortSignal): Promise<boolean> {
    const result = await this.runner.runAsync(ProgramRun.readGit(IndexGitlinks.ARGUMENTS, top, IndexGitlinks.LIMITS, signal).unlogged());
    return result.exit.code !== 0 || result.isTruncated
      || result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter).some(t => t.startsWith(Resources.gitlinkPrefix));
  }
}
