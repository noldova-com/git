/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

// What git answers for the commit each submodule's folder is at, by its path, as the text of the answer, also of one that failed.
export class SubmoduleHeadsReader {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.headCommitCheckArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, submodules: readonly string[], signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    return new Map(await Promise.all(submodules.map(async t => {
      const result = await this.runner.runAsync(ProgramRun.readGit(SubmoduleHeadsReader.ARGUMENTS, path.join(top, t), SubmoduleHeadsReader.LIMITS, signal));
      return [t, `${result.exit.code}${Resources.recordSeparator}${result.output.toString(Resources.utf8Encoding)}`] as const;
    })));
  }
}
