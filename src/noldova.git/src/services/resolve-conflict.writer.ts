/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { writeFileSync } from "node:fs";

import "@noldova/context.core";
import { type IPermissionDetail, type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { ConflictKind, ConflictResolution, GitNames, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { ConflictGoneException } from "../exceptions/conflict-gone.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { NoRoomException } from "../exceptions/no-room.exception.ts";
import { ResolutionMarkersLeftException } from "../exceptions/resolution-markers-left.exception.ts";
import { ResolutionNotOfferedException } from "../exceptions/resolution-not-offered.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { ConflictMarkers } from "../models/conflict-markers.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { IndexVersionsReader } from "./index-versions.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { StatusMarks } from "./status-marks.ts";
import { WorktreeFile } from "./worktree-file.ts";
import { WorktreeRoom } from "./worktree-room.ts";
import { WriteGuard } from "./write-guard.ts";

export class ResolveConflictWriter implements IGitWrite {
  public readonly method: string = GitNames.resolveConflictMethod;
  public readonly undo: UndoMode = UndoMode.None;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.Deny];

  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;
  private readonly hooks: HooksReader;
  private readonly filters: FilterOptionsReader;
  private readonly file: string;
  private readonly resolution: ConflictResolution;
  private readonly text: string | null;

  public constructor(runner: ProgramRunner, databases: AppDatabases, hooks: HooksReader, filters: FilterOptionsReader, file: string, resolution: ConflictResolution,
    text: string | null) {
    this.runner = runner;
    this.databases = databases;
    this.hooks = hooks;
    this.filters = filters;
    this.file = file;
    this.resolution = resolution;
    this.text = text;
  }

  public refuse(status: GitStatus): void {
    const kind = status.entries.find(t => t.path === this.file)?.conflict ?? null;
    if (Object.isNull(kind))
      throw new ConflictGoneException();
    if (!Resources.offeredResolutions[kind].includes(this.resolution))
      throw new ResolutionNotOfferedException();
    if (!Object.isNull(this.text) && ConflictMarkers.has(this.text))
      throw new ResolutionMarkersLeftException();
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const hooks = await this.hooks.readAsync(folders.top, Resources.indexHooks, signal);
    const filters = await this.filters.namesAsync(folders.top, Resources.stageFilterKinds, signal);
    const kind = status.entries.find(t => t.path === this.file)?.conflict ?? null;
    const wholeFile = kind === ConflictKind.BothModified && (this.resolution === ConflictResolution.Ours || this.resolution === ConflictResolution.Theirs);
    const details: IPermissionDetail[] = [
      { label: Resources.filesLabel, kind: PermissionDetailKind.Code, value: LogReader.withoutControls(this.file), isBare: true },
      ...wholeFile ? [{ label: Resources.wholeFileLabel, kind: PermissionDetailKind.Text, value: Resources.wholeFileNote }] : [],
      WritePermission.hooksDetail(hooks),
      ...filters.length === 0 ? [] : [WritePermission.filtersDetail(filters.map(t => LogReader.withoutControls(t)))]
    ];
    return WritePermission.create(
      GitNames.resolveConflictMethod,
      folders.top,
      Resources.formatResolveTitle(LogReader.withoutControls(this.file), Resources.resolutionNames[this.resolution]),
      details,
      ToolRisk.Medium,
      ResolveConflictWriter.OPTIONS);
  }

  // The last thing before the first write is a look at the file, which must be as the status listed it: nothing is waited for between that look and a text's write,
  // and git's own first run is compared with the status again.
  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const marks = StatusMarks.of(status);
    const target = this.resolution === ConflictResolution.Text ? await WorktreeFile.textTargetAsync(folders, this.databases, this.file) : null;
    for (const [file, blocker] of await new WorktreeRoom(folders.top, []).blockedAsync([new GitPath(this.file, undefined)]))
      throw new NoRoomException(file.text, blocker);
    const versions = await new IndexVersionsReader(this.runner).readAsync(folders.top, [this.file], signal);
    if (!Object.isNull(target))
      await WriteGuard.requireAsync();
    if (marks.hasOtherVersion(this.file, versions.get(this.file)) || marks.hasChangedNow(folders.top, this.file))
      throw new StatusMovedException();
    if (!Object.isNull(target))
      writeFileSync(target, this.text ?? "", Resources.utf8Encoding);
    else if (this.resolution === ConflictResolution.Delete) {
      await this.runGitAsync(folders, Resources.resolveRemoveArguments, Resources.removeCommand, signal);
      return;
    } else
      await this.runGitAsync(folders, this.resolution === ConflictResolution.Ours ? Resources.checkoutOursArguments : Resources.checkoutTheirsArguments,
        Resources.checkoutCommand, signal);
    await this.runGitAsync(folders, Resources.resolveAddArguments, Resources.addCommand, signal);
  }

  private async runGitAsync(folders: RepositoryFolders, options: readonly string[], command: string, signal?: AbortSignal): Promise<void> {
    const run = ProgramRun.writeGit(new GitArguments(options).withPaths([this.file]), folders.top, folders.gitFolder, folders.commonGitFolder,
      ResolveConflictWriter.LIMITS, signal);
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(command, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }
}
