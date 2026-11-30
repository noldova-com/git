/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RmOptions } from "node:fs";
import { lstat, mkdir, readdir, rm, rmdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";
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
import { CloneAddress } from "../models/clone-address.ts";
import { CloneProgress } from "../models/clone-progress.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RemoteUrl } from "../models/remote-url.ts";
import { UntrustedText } from "../models/untrusted-text.ts";
import { Resources } from "../resources.ts";
import type { GitVersionReader } from "./git-version.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class CloneWriter implements INewRepositoryWrite {
  public readonly method: string = GitNames.cloneMethod;
  public readonly folder: string;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.cloneMilliseconds);
  private static readonly REMOVE: RmOptions = {
    recursive: true, force: true, maxRetries: Resources.removeRetries, retryDelay: Resources.removeRetryMilliseconds
  };
  private readonly runner: ProgramRunner;
  private readonly log: IModuleLog;
  private readonly versions: GitVersionReader;
  private readonly url: string;
  private readonly onProgress: (phase: ClonePhase, percent: number) => void;

  public constructor(runner: ProgramRunner, log: IModuleLog, versions: GitVersionReader, url: string, folder: string, onProgress: (phase: ClonePhase, percent: number) => void) {
    this.runner = runner;
    this.log = log;
    this.versions = versions;
    this.url = url.trim();
    this.folder = path.resolve(folder);
    this.onProgress = onProgress;
  }

  public async runAsync(signal?: AbortSignal): Promise<void> {
    if (this.url.startsWith(Resources.optionPrefix) || this.url.includes(Resources.remoteHelperSeparator)
      || !Resources.clonedTransports.includes(RemoteUrl.toRemote(Resources.cloneRemoteName, this.url).transport))
      throw new UrlRefusedException();
    await this.versions.requireCloneSafeAsync(path.parse(this.folder).root);
    const address = CloneAddress.of(this.url);
    const parents = await this.claimAsync();
    const progress = new CloneProgress(this.onProgress);
    const gitArguments = new GitArguments([...Resources.cloneArguments, Resources.endOfRevisions, address.url, this.folder]);
    try {
      const result = await this.runner.runAsync(ProgramRun.newGit(gitArguments, path.parse(this.folder).root, CloneWriter.LIMITS, t => progress.write(t), signal));
      if (result.exit.code !== 0)
        CloneWriter.fail(progress.errors.length > 0 ? progress.errors : result.errors.toString(Resources.utf8Encoding), address);
    } catch (error) {
      if (!(error instanceof FolderNotEmptyException))
        await this.removeAsync(parents);
      throw error;
    }
  }

  private static fail(errors: string, address: CloneAddress): never {
    const output = new UntrustedText(errors, UntrustedSource.Repository);
    if (Resources.hostKeyFailedPattern.test(errors))
      throw new HostKeyUnknownException(output);
    if (Resources.keyRefusedPattern.test(errors))
      throw new KeyRefusedException(output);
    if (Resources.credentialsPattern.test(errors))
      throw new CredentialsNeededException(output, address.heldSecret ? Resources.cloneSecretDropped : Resources.pushCredentialsNeeded);
    if (Resources.repositoryNotFoundPattern.test(errors))
      throw new RepositoryNotFoundException(output);
    if (Resources.hostUnreachablePattern.test(errors))
      throw new HostUnreachableException(output);
    if (Resources.folderNotEmptyPattern.test(errors))
      throw new FolderNotEmptyException();
    throw new GitFailedException(Resources.cloneCommand, output);
  }

  private async claimAsync(): Promise<number | null> {
    let entries: string[];
    try {
      entries = await readdir(this.folder);
    } catch (error) {
      if (CloneWriter.isCode(error, Resources.missingFileCode))
        return await this.makeAsync();
      throw new FolderNotEmptyException();
    }
    if (entries.length > 0)
      throw new FolderNotEmptyException();
    return null;
  }

  private async makeAsync(): Promise<number> {
    let parents = 0;
    for (let folder = path.dirname(this.folder); folder !== path.dirname(folder) && await CloneWriter.isMissingAsync(folder); folder = path.dirname(folder))
      parents++;
    for (let tries = 1; ; tries++) {
      await mkdir(path.dirname(this.folder), { recursive: true });
      try {
        await mkdir(this.folder);
        return parents;
      } catch (error) {
        if (CloneWriter.isCode(error, Resources.existingFileCode))
          throw new FolderNotEmptyException();
        if (tries === Resources.makeFolderTries || !CloneWriter.isCode(error, Resources.missingFileCode))
          throw error;
      }
    }
  }

  private static async isMissingAsync(folder: string): Promise<boolean> {
    try {
      await lstat(folder);
      return false;
    } catch (error) {
      return CloneWriter.isCode(error, Resources.missingFileCode);
    }
  }

  private async removeAsync(parents: number | null): Promise<void> {
    try {
      if (!Object.isNull(parents)) {
        await rm(this.folder, CloneWriter.REMOVE);
        let folder = path.dirname(this.folder);
        for (let left = parents; left > 0 && await rmdir(folder).then(() => true, () => false); left--)
          folder = path.dirname(folder);
        return;
      }
      for (const entry of await readdir(this.folder))
        await rm(path.join(this.folder, entry), CloneWriter.REMOVE);
    } catch (error) {
      this.log.write(Resources.formatCloneCleanupFailed(this.folder, String(error)));
    }
  }

  private static isCode(error: unknown, code: string): boolean {
    return error instanceof Error && "code" in error && error.code === code;
  }
}
