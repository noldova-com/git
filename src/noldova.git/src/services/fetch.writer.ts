/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { GitNames, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CredentialsNeededException } from "../exceptions/credentials-needed.exception.ts";
import { FetchNoUpstreamException } from "../exceptions/fetch-no-upstream.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { HostKeyUnknownException } from "../exceptions/host-key-unknown.exception.ts";
import { KeyRefusedException } from "../exceptions/key-refused.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { UnsafeRepositoryException } from "../exceptions/unsafe-repository.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RemoteBinding } from "./remote-binding.ts";

export class FetchWriter implements IGitWrite {
  public readonly method: string = GitNames.fetchMethod;
  public readonly undo: UndoMode = UndoMode.None;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly FETCH: GitArguments = new GitArguments(Resources.fetchArguments);
  private static readonly FETCH_ALL: GitArguments = new GitArguments(Resources.fetchAllArguments);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ADDRESSES: GitArguments = new GitArguments(Resources.allAddressesArguments);
  private readonly runner: ProgramRunner;
  private readonly allRemotes: boolean;

  public constructor(runner: ProgramRunner, allRemotes: boolean = false) {
    this.runner = runner;
    this.allRemotes = allRemotes;
  }

  public refuse(status: GitStatus): void {
    if (!this.allRemotes && (Object.isNull(status.branch) || Object.isNull(status.upstream) || status.upstream.gone))
      throw new FetchNoUpstreamException();
  }

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  // One remote's address is handed to git. Those of all of them are compared right before instead, since a git older than 2.46 can't be handed them.
  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const gitArguments = this.allRemotes ? FetchWriter.FETCH_ALL : FetchWriter.FETCH;
    const bound = this.allRemotes || Object.isNull(status.remote) ? {} : await new RemoteBinding(this.runner).fetchAsync(folders.top, status.remote, signal);
    const addresses = this.allRemotes ? await this.addressesAsync(folders.top, signal) : null;
    const run = ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, FetchWriter.LIMITS, signal);
    const result = await this.runner.runAsync(run.withVariables(bound).comparing(async () => {
      if (!Object.isNull(addresses) && !addresses.equals(await this.addressesAsync(folders.top, signal)))
        throw new StatusMovedException();
    }));
    if (result.exit.code !== 0)
      throw FetchWriter.failureOf(result);
  }

  private async addressesAsync(top: string, signal?: AbortSignal): Promise<Buffer> {
    const result = await this.runner.runAsync(ProgramRun.readGit(FetchWriter.ADDRESSES, top, FetchWriter.READ_LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output;
  }

  // Tells why git couldn't reach a remote or read from it.
  public static failureOf(result: ProgramResult): GitFailureException {
    const errors = result.errors.toString(Resources.utf8Encoding);
    const output = { text: errors, source: UntrustedSource.Repository };
    const unsafe = Resources.unsafeRepositoryPattern.exec(errors)?.groups?.[Resources.folderGroup];
    if (!Object.isUndefined(unsafe))
      return new UnsafeRepositoryException(LogReader.toLine(unsafe), output);
    if (Resources.hostKeyFailedPattern.test(errors))
      return new HostKeyUnknownException(output);
    if (Resources.keyRefusedPattern.test(errors))
      return new KeyRefusedException(output);
    if (Resources.credentialsPattern.test(errors))
      return new CredentialsNeededException(output);
    return new GitFailedException(Resources.fetchCommand, output);
  }
}
