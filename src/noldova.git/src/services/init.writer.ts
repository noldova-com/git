/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import { GitNames, UntrustedSource } from "@noldova/git.protocol";

import { AlreadyRepositoryException } from "../exceptions/already-repository.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { NotARepositoryException } from "../exceptions/not-a-repository.exception.ts";
import type { INewRepositoryWrite } from "../interfaces/i-new-repository-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { UntrustedText } from "../models/untrusted-text.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";
import type { RepositoryReader } from "./repository.reader.ts";

export class InitWriter implements INewRepositoryWrite {
  public readonly method: string = GitNames.initMethod;
  public readonly folder: string;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private readonly runner: ProgramRunner;
  private readonly repositories: Pick<RepositoryReader, "readAsync">;

  public constructor(runner: ProgramRunner, repositories: Pick<RepositoryReader, "readAsync">, folder: string) {
    this.runner = runner;
    this.repositories = repositories;
    this.folder = path.resolve(folder);
  }

  public async runAsync(signal?: AbortSignal): Promise<void> {
    if (await this.isRepositoryAsync())
      throw new AlreadyRepositoryException();
    const gitArguments = new GitArguments([...Resources.initArguments, Resources.endOfRevisions, this.folder]);
    const result = await this.runner.runAsync(ProgramRun.newGit(gitArguments, path.parse(this.folder).root, InitWriter.LIMITS, null, signal));
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.initCommand, new UntrustedText(result.errors.toString(Resources.utf8Encoding), UntrustedSource.Repository));
  }

  private async isRepositoryAsync(): Promise<boolean> {
    try {
      await this.repositories.readAsync(this.folder);
      return true;
    } catch (error) {
      if (error instanceof NotARepositoryException)
        return false;
      throw error;
    }
  }
}
