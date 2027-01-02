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

import { WriteComparison } from "../enums/write-comparison.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { UnreadableOutputException } from "../exceptions/unreadable-output.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IListedFiles } from "../interfaces/i-listed-files.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import type { ShownFileCheck } from "./shown-file.check.ts";

export class UnstageWriter implements IGitWrite {
  public readonly method: string = GitNames.unstageMethod;
  public readonly comparison: WriteComparison = WriteComparison.Index;
  public readonly undo: UndoMode = UndoMode.Index;
  public readonly isVouchable: boolean = true;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly STAGED: GitArguments = new GitArguments(Resources.stagedEntriesArguments);
  private static readonly ENTRIES: GitArguments = new GitArguments(Resources.unstageArguments);
  private static readonly FIRST: GitArguments = new GitArguments(Resources.unstageFirstArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;
  private readonly shown: ShownFileCheck | null;
  private readonly listed: IListedFiles | null;
  private input: Buffer | null = null;

  public constructor(runner: ProgramRunner, hooks: HooksReader, paths: readonly (string | GitPath)[], all: boolean = false,
    shown: ShownFileCheck | null = null, listed: IListedFiles | null = null) {
    this.runner = runner;
    this.hooks = hooks;
    this.paths = paths;
    this.all = all;
    this.shown = shown;
    this.listed = listed;
  }

  // Refuses a name more than one file or folder is shown as, one with nothing to unstage, or a part of the changes where a file and a folder replaced each other, before
  // anything is sent, so an agent's tool learns that nothing ran.
  public refuse(status: GitStatus): void {
    StatusPaths.requireUnstageable(status, this.pathsOf(status));
  }

  public takesStaged(status: GitStatus): readonly string[] {
    // Without the list that was shown, what a path named in it isn't known.
    if (Object.isNull(this.listed))
      throw new StatusMovedException();
    StatusPaths.requireUnstagedAsShown(status, this.paths, this.all, this.listed);
    return this.pathsOf(status).map(t => GitPath.keyOf(t.text, t.bytes));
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

  // Checks the choice against the index as it is right before the write, so a refusal comes before anything is sent.
  public async prepareAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    this.input = await this.inputAsync(folders, status, signal);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const input = this.input ?? await this.inputAsync(folders, status, signal);
    // With nothing left to write the file may still be another one than its diff showed, which the person is told.
    if (input.length === 0) {
      await this.shown?.requireAsync(folders, status);
      return;
    }
    const run = ProgramRun.writeGit(Object.isNull(status.head) ? UnstageWriter.FIRST : UnstageWriter.ENTRIES, folders.top, folders.gitFolder, folders.commonGitFolder,
      UnstageWriter.LIMITS.forPaths(this.pathsOf(status).length), signal).withInput(input).comparing(async () => await this.shown?.requireAsync(folders, status));
    UnstageWriter.requireDone(await this.runner.runAsync(run), Resources.updateIndexCommand);
  }

  private async inputAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<Buffer> {
    const paths = this.pathsOf(status);

    return paths.length === 0 || Object.isNull(status.head) ? GitPath.toInput(paths) : await this.entriesAsync(folders, paths, signal);
  }

  // What HEAD has at each of the paths that is staged, as git's --index-info reads it: a mode of zeros takes the path out of the index.
  private async entriesAsync(folders: RepositoryFolders, paths: readonly GitPath[], signal?: AbortSignal): Promise<Buffer> {
    const chosen = new Set(paths.map(t => t.raw));
    const result = await this.runner.runAsync(ProgramRun.readGit(UnstageWriter.STAGED, folders.top, UnstageWriter.READ_LIMITS, signal));
    UnstageWriter.requireDone(result, Resources.diffIndexCommand);
    if (result.isTruncated)
      throw new UnreadableOutputException(Resources.diffIndexCommand, Resources.stagedEntriesPart);

    const put = new Map<string, string>();
    const staying = new Map<string, string>();
    const lines = result.output.toString(Resources.latin1Encoding).replaceAll(Resources.stagedEntryPattern, (_, mode: string, id: string, path: string) => {
      const isNew = mode === Resources.noMode;
      if (chosen.has(path) !== isNew)
        (isNew ? staying : put).set(path, GitPath.fromBytes(Buffer.from(path, Resources.latin1Encoding)).text);
      return chosen.has(path) ? `${mode} ${id}\t${path}${Resources.nulCharacter}` : "";
    });
    // The index as it is now has the last word, since git would let a path take the place of one that came after the status was read.
    StatusPaths.requireRoom(put, staying);

    return Buffer.from(lines, Resources.latin1Encoding);
  }

  private static requireDone(result: ProgramResult, command: string): void {
    if (result.exit.code !== 0)
      throw new GitFailedException(command, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private pathsOf(status: GitStatus): readonly GitPath[] {
    return StatusPaths.toUnstage(status, this.paths, this.all);
  }
}
