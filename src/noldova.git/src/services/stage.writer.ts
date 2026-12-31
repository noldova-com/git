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

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import type { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class StageWriter implements IGitWrite {
  public readonly method: string = GitNames.stageMethod;
  public readonly undo: UndoMode = UndoMode.Index;
  public readonly isVouchable: boolean = true;
  public hasWritten: boolean = false;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.stageArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  private readonly filters: FilterOptionsReader;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;
  private readonly onProgress: ((done: number, total: number) => void) | null;
  private readonly isCancelled: () => boolean;

  public constructor(
    runner: ProgramRunner,
    hooks: HooksReader,
    filters: FilterOptionsReader,
    paths: readonly (string | GitPath)[],
    all: boolean = false,
    onProgress: ((done: number, total: number) => void) | null = null,
    isCancelled: () => boolean = () => false) {
    this.runner = runner;
    this.hooks = hooks;
    this.filters = filters;
    this.paths = paths;
    this.all = all;
    this.onProgress = onProgress;
    this.isCancelled = isCancelled;
  }

  // Refuses a name more than one file or folder is shown as, or a part of the changes where a file and a folder replaced each other, before anything is sent, so an agent's tool learns that nothing ran.
  public refuse(status: GitStatus): void {
    this.pathsOf(status);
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
    if (paths.length === 0)
      return;
    for (let start = 0; start < paths.length; start += Resources.stageBatchPaths) {
      // A cancel, or the call's signal, such as an agent tool's deadline, stops the stage between batches, never git itself, which would leave index.lock.
      if (signal?.aborted === true && start === 0)
        throw signal.reason;
      if (this.isCancelled() && start === 0)
        throw new MethodFailureException(new Failure(DesktopCode.Cancelled, Resources.stageCancelled));
      if (signal?.aborted === true || this.isCancelled())
        return;
      const batch = paths.slice(start, start + Resources.stageBatchPaths);
      await this.stageAsync(folders, batch, start, paths.length);
      this.hasWritten = true;
      this.onProgress?.(start + batch.length, paths.length);
    }
  }

  // Stages one batch; git add --verbose writes a line for each path it stages, which counts the batch's progress as git goes.
  private async stageAsync(folders: RepositoryFolders, batch: readonly GitPath[], done: number, total: number): Promise<void> {
    let lines = 0;
    const run = ProgramRun.writeGitPaths(StageWriter.ARGUMENTS, batch, folders.top, folders.gitFolder, folders.commonGitFolder, StageWriter.LIMITS)
      .watchingOutput(chunk => {
        lines += StageWriter.linesIn(chunk);
        this.onProgress?.(done + Math.min(lines, batch.length), total);
      });
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.addCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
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
