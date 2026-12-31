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
import { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

// The versions of files the index holds now.
export class IndexVersionsReader {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.stageIndexArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.indexOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // The version of each of the paths the index holds, or of each stage of one in conflict, by path. It lists the whole index, since matching thousands of paths takes git longer.
  public async readAsync(top: string, paths: readonly string[], signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    const result = await this.runner.runAsync(ProgramRun.readGit(IndexVersionsReader.ARGUMENTS, top, IndexVersionsReader.LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.lsFilesCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const wanted = new Map(paths.map(t => [new GitPath(t, undefined).raw, t]));
    const versions = new Map<string, string>();
    for (const record of result.output.toString(Resources.latin1Encoding).split(Resources.nulCharacter)) {
      const end = record.indexOf(Resources.tab);
      const file = wanted.get(record.slice(end + 1));
      if (!Object.isUndefined(file))
        versions.set(file, [...versions.has(file) ? [versions.get(file)] : [], record.slice(0, end)].join(Resources.nulCharacter));
    }
    return versions;
  }
}
