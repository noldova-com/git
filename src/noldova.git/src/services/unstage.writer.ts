/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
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
import type { HooksReader } from "./hooks.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class UnstageWriter implements IGitWrite {
  public readonly method: string = GitNames.unstageMethod;
  public readonly undo: UndoMode = UndoMode.Index;
  public readonly isVouchable: boolean = true;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly RESTORE: GitArguments = new GitArguments(Resources.restoreStagedArguments);
  private static readonly REMOVE: GitArguments = new GitArguments(Resources.removeCachedArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;

  public constructor(runner: ProgramRunner, hooks: HooksReader, paths: readonly (string | GitPath)[], all: boolean = false) {
    this.runner = runner;
    this.hooks = hooks;
    this.paths = paths;
    this.all = all;
  }

  // Refuses a name more than one file or folder is shown as, or a part of the changes where a file and a folder replaced each other, before anything is sent, so an agent's tool learns that nothing ran.
  public refuse(status: GitStatus): void {
    this.pathsOf(status);
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const hooks = await this.hooks.readAsync(folders.top, Resources.indexHooks, signal);
    if (!Object.isNull(hooks) && hooks.length === 0)
      return null;
    const paths = this.pathsOf(status);

    return WritePermission.create(
      GitNames.unstageMethod,
      folders.top,
      Resources.formatUnstageTitle(paths.length),
      [
        {
          label: Resources.filesLabel, kind: PermissionDetailKind.Code, value: paths.map(t => LogReader.withoutControls(t.text)).join(Resources.lineEnd),
          isBare: true
        },
        WritePermission.hooksDetail(hooks)
      ],
      ToolRisk.Low,
      UnstageWriter.OPTIONS);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const gitArguments = Object.isNull(status.head) ? UnstageWriter.REMOVE : UnstageWriter.RESTORE;
    const paths = this.pathsOf(status);
    if (paths.length === 0)
      return;
    const run = ProgramRun.writeGitPaths(gitArguments, StatusPaths.outermost(paths), folders.top, folders.gitFolder, folders.commonGitFolder, UnstageWriter.LIMITS, signal);
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(gitArguments.options), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private pathsOf(status: GitStatus): readonly GitPath[] {
    return StatusPaths.toUnstage(status, this.paths, this.all);
  }
}
