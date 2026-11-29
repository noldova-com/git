/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdir, rm } from "node:fs/promises";
import path from "node:path";

import { type ClonePhase, GitNames, UntrustedSource } from "@noldova/git.protocol";

import { CredentialsNeededException } from "../exceptions/credentials-needed.exception.ts";
import { FolderNotEmptyException } from "../exceptions/folder-not-empty.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { HostKeyUnknownException } from "../exceptions/host-key-unknown.exception.ts";
import { HostUnreachableException } from "../exceptions/host-unreachable.exception.ts";
import { KeyRefusedException } from "../exceptions/key-refused.exception.ts";
import { RepositoryNotFoundException } from "../exceptions/repository-not-found.exception.ts";
import { UrlRefusedException } from "../exceptions/url-refused.exception.ts";
import type { INewRepositoryWrite } from "../interfaces/i-new-repository-write.ts";
import { CloneProgress } from "../models/clone-progress.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RemoteUrl } from "../models/remote-url.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class CloneWriter implements INewRepositoryWrite {
  public readonly method: string = GitNames.cloneMethod;
  public readonly folder: string;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.cloneMilliseconds);
  private readonly runner: ProgramRunner;
  private readonly url: string;
  private readonly onProgress: (phase: ClonePhase, percent: number) => void;

  public constructor(runner: ProgramRunner, url: string, folder: string, onProgress: (phase: ClonePhase, percent: number) => void = () => undefined) {
    this.runner = runner;
    this.url = url;
    this.folder = path.resolve(folder);
    this.onProgress = onProgress;
  }

  public async runAsync(signal?: AbortSignal): Promise<void> {
    if (this.url.startsWith(Resources.optionPrefix) || this.url.includes(Resources.remoteHelperSeparator)
      || !Resources.clonedTransports.includes(RemoteUrl.toRemote(Resources.cloneRemoteName, this.url).transport))
      throw new UrlRefusedException();
    const existed = await this.requireEmptyAsync();
    const progress = new CloneProgress(this.onProgress);
    const gitArguments = new GitArguments([...Resources.cloneArguments, Resources.endOfRevisions, this.url, this.folder]);
    try {
      const result = await this.runner.runAsync(ProgramRun.newGit(gitArguments, path.parse(this.folder).root, CloneWriter.LIMITS, t => progress.write(t), signal));
      if (result.exit.code !== 0)
        CloneWriter.fail(progress.errors.length > 0 ? progress.errors : result.errors.toString(Resources.utf8Encoding));
    } catch (error) {
      await this.removeAsync(existed);
      throw error;
    }
  }

  private static fail(errors: string): never {
    const output = { text: errors, source: UntrustedSource.Repository };
    if (Resources.hostKeyFailedPattern.test(errors))
      throw new HostKeyUnknownException(output);
    if (Resources.keyRefusedPattern.test(errors))
      throw new KeyRefusedException(output);
    if (Resources.credentialsPattern.test(errors))
      throw new CredentialsNeededException(output);
    if (Resources.repositoryNotFoundPattern.test(errors))
      throw new RepositoryNotFoundException(output);
    if (Resources.hostUnreachablePattern.test(errors))
      throw new HostUnreachableException(output);
    if (Resources.folderNotEmptyPattern.test(errors))
      throw new FolderNotEmptyException();
    throw new GitFailedException(Resources.cloneCommand, output);
  }

  private async requireEmptyAsync(): Promise<boolean> {
    let entries: string[];
    try {
      entries = await readdir(this.folder);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === Resources.missingFileCode)
        return false;
      throw new FolderNotEmptyException();
    }
    if (entries.length > 0)
      throw new FolderNotEmptyException();
    return true;
  }

  private async removeAsync(existed: boolean): Promise<void> {
    if (!existed) {
      await rm(this.folder, { recursive: true, force: true });
      return;
    }
    const entries = await readdir(this.folder).catch((): string[] => []);
    for (const entry of entries)
      await rm(path.join(this.folder, entry), { recursive: true, force: true });
  }
}
