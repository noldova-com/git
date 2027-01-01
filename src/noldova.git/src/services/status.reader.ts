/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { lstat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { GitStatus, type StatusUpstream, UntrustedSource } from "@noldova/git.protocol";

import { ContentMissingException } from "../exceptions/content-missing.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { ParsedStatus } from "../models/parsed-status.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { FilePresence } from "./file-presence.ts";
import { FilterOptionsReader } from "./filter-options.reader.ts";
import { LfsPointerReader } from "./lfs-pointer.reader.ts";
import { LineCountsReader } from "./line-counts.reader.ts";
import { OperationMark } from "./operation-mark.ts";
import { OperationReader } from "./operation.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RemoteReader } from "./remote.reader.ts";
import { RepositoryIdentity } from "./repository-identity.ts";
import { StatusFingerprint } from "./status-fingerprint.ts";
import { StatusMarks } from "./status-marks.ts";
import { StatusParser } from "./status.parser.ts";

export class StatusReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.statusArguments);
  private static readonly WITHOUT_RENAMES: GitArguments = new GitArguments([...Resources.statusArguments, Resources.noRenamesOption]);
  private static readonly UPSTREAM_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly UPSTREAM: GitArguments = new GitArguments(Resources.upstreamIdArguments);
  private static readonly SUBMODULE_HEAD: GitArguments = new GitArguments(Resources.headCommitCheckArguments);
  private readonly runner: ProgramRunner;
  private readonly counts: LineCountsReader;
  private readonly remotes: RemoteReader;
  private readonly filters: FilterOptionsReader;
  private readonly pointers: LfsPointerReader;

  public constructor(runner: ProgramRunner, databases: AppDatabases) {
    this.runner = runner;
    this.counts = new LineCountsReader(runner, databases);
    this.remotes = new RemoteReader(runner);
    this.filters = new FilterOptionsReader(runner);
    this.pointers = new LfsPointerReader(runner, databases);
  }

  public async readAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<GitStatus> {
    return await this.readCountingAsync(folders, true, signal);
  }

  // Reads the status with every entry's line counts left null: counting is most of a large status's time, and a write's check, the change monitor and a list
  // shown before its counts need none.
  public async readUncountedAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<GitStatus> {
    return await this.readCountingAsync(folders, false, signal);
  }

  // Reads as readUncountedAsync does, and gives way to any other read of the worktree, with a RunYieldedException.
  public async checkAsync(folders: RepositoryFolders, signal: AbortSignal): Promise<GitStatus> {
    return await this.readCountingAsync(folders, false, signal, true);
  }

  // Adds the line counts to a status read without them.
  public async countAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<GitStatus> {
    const entries = await this.counts.countAsync(folders, status.entries, await this.filters.readAsync(folders.top, signal), signal);
    return new GitStatus(status.branch, status.head, status.upstream, entries, status.truncated, status.fingerprint, status.operation, status.remote, status.uncheckedLfsFiles,
      status.fetchedAt, status.more, undefined, status.repository);
  }

  private async readCountingAsync(folders: RepositoryFolders, counted: boolean, signal?: AbortSignal, yields: boolean = false): Promise<GitStatus> {
    const [filters, result] = await this.runner.statusLanes.runPreparedAsync(folders.top, yields, signal, stop => this.filters.readAsync(folders.top, stop),
      async (settings, stop) => [settings, await this.runStatusAsync(folders, settings, stop)] as const);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.statusCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const parsed = StatusParser.parse(result.output, result.isTruncated);
    // The marks stat every changed file as git listed it, so they are read while the LFS check reads the pointers.
    const [checked, marks, heads] = await Promise.all([
      this.pointers.cleanAsync(folders.top, parsed.entries, signal),
      StatusMarks.readAsync(folders.top, parsed.entries, parsed.versions),
      this.readSubmoduleHeadsAsync(folders, parsed, signal)
    ]);
    const files = await StatusFingerprint.readAsync(folders.gitFolder, result.output, parsed, marks, heads);
    const [entries, operation, operationMark, remote, upstreamId, fetchedAt, repository] = await Promise.all([
      counted ? this.counts.countAsync(folders, checked.entries, filters, signal) : checked.entries,
      OperationReader.readAsync(folders.gitFolder),
      OperationMark.readAsync(folders.gitFolder),
      this.remotes.readAsync(folders.top, parsed.branch, signal),
      this.readUpstreamIdAsync(folders.top, parsed.upstream, signal),
      StatusReader.readFetchedAtAsync(folders.gitFolder),
      RepositoryIdentity.ofAsync(folders)
    ]);
    const fingerprint = StatusFingerprint.of(files, repository, remote, upstreamId, operationMark, parsed, checked.entries);
    return marks.keepFor(parsed.toStatus(entries, fingerprint, operation, remote, checked.unchecked, upstreamId, fetchedAt, repository));
  }

  // Finding renames compares contents, so a partial clone that left some of them out has its status read without renames.
  private async runStatusAsync(folders: RepositoryFolders, settings: readonly string[], signal?: AbortSignal): Promise<ProgramResult> {
    const runAsync = (gitArguments: GitArguments): Promise<ProgramResult> => this.runner.indexCopies.readAsync(folders.gitFolder,
      indexFile => this.runner.runAsync(ProgramRun.readGit(gitArguments.withSettings(settings), folders.top, StatusReader.LIMITS, signal).withIndex(indexFile)));
    try {
      return await runAsync(StatusReader.ARGUMENTS);
    } catch (error) {
      if (!(error instanceof ContentMissingException))
        throw error;
      return await runAsync(StatusReader.WITHOUT_RENAMES);
    }
  }

  private async readSubmoduleHeadsAsync(folders: RepositoryFolders, parsed: ParsedStatus, signal?: AbortSignal): Promise<Buffer> {
    const heads = await Promise.all(parsed.entries.filter(t => !Object.isNull(t.submodule)).map(async t => {
      const result = await this.runner.runAsync(ProgramRun.readGit(StatusReader.SUBMODULE_HEAD, path.join(folders.top, t.path), StatusReader.UPSTREAM_LIMITS, signal));
      return Buffer.concat([Buffer.from(`${result.exit.code}${Resources.recordSeparator}`), result.output]);
    }));
    return Buffer.concat(heads);
  }

  private static async readFetchedAtAsync(gitFolder: string): Promise<string | null> {
    try {
      const stats = await lstat(path.join(gitFolder, Resources.fetchHeadFile));
      return stats.mtime.toISOString().replace(Resources.millisecondsPattern, Resources.utcSuffix);
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }

  private async readUpstreamIdAsync(top: string, upstream: StatusUpstream | null, signal?: AbortSignal): Promise<string | null> {
    if (Object.isNull(upstream) || upstream.gone)
      return null;
    const result = await this.runner.runAsync(ProgramRun.readGit(StatusReader.UPSTREAM, top, StatusReader.UPSTREAM_LIMITS, signal));
    if (result.exit.code === Resources.refMissingExitCode)
      return null;
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.upstreamIdCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output.toString(Resources.utf8Encoding).trim();
  }
}
