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
  private static readonly MARKED: GitArguments = new GitArguments(Resources.markedFilesArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.indexOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // The version of each of the paths the index holds, or of each stage of one in conflict, by path, and null for each of the marked ones, of those `git add -N`
  // marked, that is only marked still: the index lists it with the version of an empty file. It lists the whole index, since matching thousands of paths takes git longer.
  public async readAsync(top: string, paths: readonly string[], signal?: AbortSignal, marked: readonly string[] = []): Promise<ReadonlyMap<string, string | null>> {
    const wanted = new Map(paths.map(t => [new GitPath(t, undefined).raw, t]));
    const versions = new Map<string, string | null>();
    for (const record of await this.listAsync(IndexVersionsReader.ARGUMENTS, Resources.lsFilesCommand, top, signal)) {
      const end = record.indexOf(Resources.tab);
      const file = wanted.get(record.slice(end + 1));
      if (!Object.isUndefined(file))
        versions.set(file, [...versions.has(file) ? [versions.get(file)] : [], record.slice(0, end)].join(Resources.nulCharacter));
    }
    if (marked.length > 0) {
      const still = new Set(await this.listAsync(IndexVersionsReader.MARKED, Resources.diffFilesCommand, top, signal));
      for (const file of marked)
        if (still.has(new GitPath(file, undefined).raw))
          versions.set(file, null);
    }
    return versions;
  }

  private async listAsync(gitArguments: GitArguments, command: string, top: string, signal?: AbortSignal): Promise<readonly string[]> {
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, IndexVersionsReader.LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(command, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output.toString(Resources.latin1Encoding).split(Resources.nulCharacter);
  }
}
