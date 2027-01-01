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
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.indexEntriesArguments);
  private static readonly MARKED: GitArguments = new GitArguments(Resources.markedFilesArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.indexOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // The whole entry the index has for each of the paths, by its key, which is the path itself where it is text: git's tag for it, which tells one the index holds back from the working folder, its mode, id and
  // stage, one for each stage of a file in conflict; or null for one that `git add -N` only marked, which the index lists as it lists an empty file. It lists the whole
  // index, since matching thousands of paths takes git longer.
  public async readAsync(top: string, paths: readonly (string | GitPath)[], signal?: AbortSignal): Promise<ReadonlyMap<string, string | null>> {
    const wanted = new Map(paths.map(t => Object.isString(t) ? new GitPath(t, undefined) : t).map(t => [t.raw, GitPath.keyOf(t.text, t.bytes)]));
    const versions = new Map<string, string | null>();
    let hasEmpty = false;
    for (const record of await this.listAsync(IndexVersionsReader.ARGUMENTS, Resources.lsFilesCommand, top, signal)) {
      const end = record.indexOf(Resources.tab);
      const file = wanted.get(record.slice(end + 1));
      if (!Object.isUndefined(file)) {
        versions.set(file, [...versions.has(file) ? [versions.get(file)] : [], record.slice(0, end)].join(Resources.nulCharacter));
        hasEmpty ||= Resources.emptyFileIds.some(t => record.includes(t));
      }
    }
    if (hasEmpty)
      for (const name of await this.listAsync(IndexVersionsReader.MARKED, Resources.diffFilesCommand, top, signal)) {
        const file = wanted.get(name);
        if (!Object.isUndefined(file))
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
