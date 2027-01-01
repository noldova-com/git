/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { Failure, FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { type IPermissionRequest, MethodFailureException, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { GitNames, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { StoppedPartwayException } from "../exceptions/stopped-partway.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { IndexVersionsReader } from "./index-versions.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import type { ShownFileCheck } from "./shown-file.check.ts";
import { StatusMarks } from "./status-marks.ts";
import { WriteGuard } from "./write-guard.ts";

export class StageWriter implements IGitWrite {
  public readonly method: string = GitNames.stageMethod;
  public readonly comparison: WriteComparison = WriteComparison.Index;
  public readonly undo: UndoMode = UndoMode.Index;
  public readonly isVouchable: boolean = true;
  public hasWritten: boolean = false;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly PRESENT: GitArguments = new GitArguments(Resources.stageArguments);
  private static readonly DELETED: GitArguments = new GitArguments(Resources.stageDeletedArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  private readonly filters: FilterOptionsReader;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;
  private readonly onProgress: ((done: number, total: number) => void) | null;
  private readonly isCancelled: () => boolean;
  private readonly shown: ShownFileCheck | null;

  public constructor(
    runner: ProgramRunner,
    hooks: HooksReader,
    filters: FilterOptionsReader,
    paths: readonly (string | GitPath)[],
    all: boolean = false,
    onProgress: ((done: number, total: number) => void) | null = null,
    isCancelled: () => boolean = () => false,
    shown: ShownFileCheck | null = null) {
    this.runner = runner;
    this.hooks = hooks;
    this.filters = filters;
    this.paths = paths;
    this.all = all;
    this.onProgress = onProgress;
    this.isCancelled = isCancelled;
    this.shown = shown;
  }

  // Refuses a name more than one file or folder is shown as, one with nothing to stage, or a part of the changes where a file and a folder replaced each other, before
  // anything is sent, so an agent's tool learns that nothing ran.
  public refuse(status: GitStatus): void {
    StatusPaths.requireStageable(status, this.pathsOf(status));
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const hooks = await this.hooks.readAsync(folders.top, Resources.indexHooks, signal);
    const filters = await this.filters.namesAsync(folders.top, Resources.stageFilterKinds, signal);
    if (!Object.isNull(hooks) && hooks.length === 0 && filters.length === 0)
      return null;
    const paths = this.pathsOf(status);

    return WritePermission.create(
      GitNames.stageMethod,
      folders.top,
      Resources.formatStageTitle(paths.length),
      [
        {
          label: Resources.filesLabel, kind: PermissionDetailKind.Code, value: paths.map(t => LogReader.withoutControls(t.text)).join(Resources.lineEnd),
          isBare: true
        },
        WritePermission.hooksDetail(hooks),
        ...filters.length === 0 ? [] : [WritePermission.filtersDetail(filters.map(t => LogReader.withoutControls(t)))]
      ],
      ToolRisk.Low,
      StageWriter.OPTIONS);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const paths = this.pathsOf(status);
    const deleted = StatusPaths.deletedIn(status);
    // The deleted files go first, since a new one may take the place of a folder they were in.
    const batches = [
      ...StageWriter.batchesOf(StageWriter.DELETED, paths.filter(t => deleted.has(t.raw))), ...StageWriter.batchesOf(StageWriter.PRESENT, paths.filter(t => !deleted.has(t.raw)))
    ];
    let done = 0;
    for (const [gitArguments, batch] of batches) {
      // A cancel, or the call's signal, such as an agent tool's deadline, stops the stage between batches, never git itself, which would leave index.lock.
      if (signal?.aborted === true && done === 0)
        throw signal.reason;
      if (this.isCancelled() && done === 0)
        throw new MethodFailureException(new Failure(DesktopCode.Cancelled, Resources.stageCancelled));
      if (signal?.aborted === true || this.isCancelled())
        return;
      const before = done;
      try {
        await this.stageAsync(folders, gitArguments, batch, done, paths.length, async () => {
          if (before > 0)
            await this.requireStagedAsync(folders.top, batch, StatusMarks.of(status), signal);
          await this.shown?.requireAsync(folders, status);
        });
      } catch (error) {
        throw before > 0 && error instanceof StatusMovedException ? new StoppedPartwayException(Resources.formatStagedSoFar(before, paths.length)) : error;
      }
      this.hasWritten = true;
      done += batch.length;
      this.onProgress?.(done, paths.length);
    }
  }

  // The guard compares the branch, its commit, the operation in progress and the index before the first batch, which itself changes the index, so a later one compares
  // what is staged for its own files. What a file holds may be newer than what was shown, as with `git add`: staging it loses nothing.
  private async requireStagedAsync(top: string, batch: readonly GitPath[], marks: StatusMarks, signal?: AbortSignal): Promise<void> {
    await WriteGuard.requireBaseAsync();
    const versions = await new IndexVersionsReader(this.runner).readAsync(top, batch, signal);
    if (batch.map(t => GitPath.keyOf(t.text, t.bytes)).some(t => marks.hasOtherVersion(t, versions.get(t))))
      throw new StatusMovedException();
  }

  private static batchesOf(gitArguments: GitArguments, paths: readonly GitPath[]): readonly (readonly [GitArguments, readonly GitPath[]])[] {
    return Array.from({ length: Math.ceil(paths.length / Resources.stageBatchPaths) },
      (_, i) => [gitArguments, paths.slice(i * Resources.stageBatchPaths, (i + 1) * Resources.stageBatchPaths)] as const);
  }

  // Stages one batch; git's --verbose writes a line for each path it stages, which counts the batch's progress as git goes.
  private async stageAsync(folders: RepositoryFolders, gitArguments: GitArguments, batch: readonly GitPath[], done: number, total: number,
    compare: () => Promise<void>): Promise<void> {
    let lines = 0;
    const run = ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, StageWriter.LIMITS.forPaths(batch.length))
      .withInput(GitPath.toInput(batch))
      .watchingOutput(chunk => {
        lines += StageWriter.linesIn(chunk);
        this.onProgress?.(done + Math.min(lines, batch.length), total);
      })
      .comparing(compare);
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.updateIndexCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private static linesIn(chunk: Buffer): number {
    let count = 0;
    for (let at = chunk.indexOf(Resources.lineEndByte); at >= 0; at = chunk.indexOf(Resources.lineEndByte, at + 1))
      count++;
    return count;
  }

  private pathsOf(status: GitStatus): readonly GitPath[] {
    return StatusPaths.toStage(status, this.paths, this.all);
  }
}
