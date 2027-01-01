/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import type { GitOperation } from "@noldova/git.protocol";

import { OperationLeftException } from "../exceptions/operation-left.exception.ts";
import { RepositoryMovedException } from "../exceptions/repository-moved.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { GitArguments } from "../models/git-arguments.ts";
import type { OperationStart } from "../models/operation-start.ts";
import type { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import { OperationReader } from "./operation.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Ends the operation a command left as it failed, and only when it is surely that one: git aborts whatever is in progress, which may be another program's by then, also one
// of the same commits. So git has to have said that it began one, the one there has to have begun before git ended, and the caller compares what it is of. Any other is left.
export class StartedOperation {
  private readonly runner: ProgramRunner;
  private readonly folders: RepositoryFolders;
  private readonly command: string;
  private readonly limits: ProgramLimits;
  private readonly start: OperationStart;
  private readonly isOwnAsync: () => Promise<boolean>;

  public constructor(runner: ProgramRunner, folders: RepositoryFolders, command: string, limits: ProgramLimits, start: OperationStart,
    isOwnAsync: () => Promise<boolean>) {
    this.runner = runner;
    this.folders = folders;
    this.command = command;
    this.limits = limits;
    this.start = start;
    this.isOwnAsync = isOwnAsync;
  }

  // Fails when something is left, or when nothing tells whether it is.
  public async endAsync(output: IUntrustedText, endedAt: number, signal?: AbortSignal): Promise<void> {
    try {
      if (Object.isNull(await this.readLeftAsync()))
        return;
      if (this.start.text.test(output.text))
        await this.abortAsync(endedAt, signal);
    } catch (error) {
      if (signal?.aborted === true || error instanceof RepositoryMovedException)
        throw error;
      if (!(error instanceof StatusMovedException))
        throw new OperationLeftException(this.command, output, null);
    }
    let left: GitOperation | null;
    try {
      left = await this.readLeftAsync();
    } catch {
      throw new OperationLeftException(this.command, output, null);
    }
    if (!Object.isNull(left))
      throw new OperationLeftException(this.command, output, left.kind);
  }

  private async abortAsync(endedAt: number, signal?: AbortSignal): Promise<void> {
    const { top, gitFolder, commonGitFolder } = this.folders;
    const abort = ProgramRun.writeGit(new GitArguments([this.command, Resources.abortOption]), top, gitFolder, commonGitFolder, this.limits, signal);
    await this.runner.runAsync(abort.comparing(async () => {
      const begun = await FilePresence.entryAsync(path.join(gitFolder, this.start.file));
      if (Object.isNull(begun) || Math.floor(begun.ctimeMs) > endedAt || !await this.isOwnAsync())
        throw new StatusMovedException();
    }));
  }

  private async readLeftAsync(): Promise<GitOperation | null> {
    return await OperationReader.readAsync(this.folders.gitFolder);
  }
}
