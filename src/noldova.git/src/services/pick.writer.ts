/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import { type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { GitNames, type GitStatus, OperationKind, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { PickDuringOperationException } from "../exceptions/pick-during-operation.exception.ts";
import { PickEmptyException } from "../exceptions/pick-empty.exception.ts";
import { PickStoppedException } from "../exceptions/pick-stopped.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import type { OperationStart } from "../models/operation-start.ts";
import { PickedCommit } from "../models/picked-commit.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { LogReader } from "./log.reader.ts";
import { OperationReader } from "./operation.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { StartedOperation } from "./started-operation.ts";
import { WriteGuard } from "./write-guard.ts";

export class PickWriter implements IGitWrite {
  public readonly undo: UndoMode = UndoMode.Keep;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  public readonly method: string;
  private readonly id: string;

  public constructor(runner: ProgramRunner, hooks: HooksReader, method: string, id: string) {
    this.runner = runner;
    this.hooks = hooks;
    this.method = method;
    this.id = id;
  }

  private get command(): string {
    if (this.isMerge)
      return Resources.mergeCommand;
    return this.isRevert ? Resources.revertCommand : Resources.cherryPickCommand;
  }

  private get isRevert(): boolean {
    return this.method === GitNames.revertMethod;
  }

  private get start(): OperationStart {
    if (this.isMerge)
      return Resources.mergeStart;
    return this.isRevert ? Resources.revertStart : Resources.cherryPickStart;
  }

  private get kind(): OperationKind {
    if (this.isMerge)
      return OperationKind.Merge;
    return this.isRevert ? OperationKind.Revert : OperationKind.CherryPick;
  }

  private get isMerge(): boolean {
    return this.method === GitNames.mergeMethod;
  }

  private formatTitle(shortId: string, branch: string | null): string {
    if (this.isMerge)
      return Resources.formatMergeTitle(shortId, branch);
    return this.isRevert ? Resources.formatRevertTitle(shortId, branch) : Resources.formatCherryPickTitle(shortId, branch);
  }

  public refuse(status: GitStatus): void {
    if (status.entries.some(t => !Object.isNull(t.conflict)) || !Object.isNull(status.operation))
      throw new PickDuringOperationException();
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const commit = await this.readAsync(folders.top, signal);
    const hooks = await this.hooks.readAsync(folders.top, this.isMerge ? Resources.mergeHooks : Resources.commitHooks, signal);
    const shortId = this.id.slice(0, Resources.shortIdLength);
    return WritePermission.create(
      this.method,
      folders.top,
      this.formatTitle(shortId, status.branch),
      [{ label: Resources.commitSubjectLabel, kind: PermissionDetailKind.Text, value: commit.subject }, WritePermission.hooksDetail(hooks)],
      ToolRisk.Medium,
      PickWriter.OPTIONS);
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const gitArguments = new GitArguments([...await this.argumentsAsync(folders.top, signal), this.id]).withSettings(Resources.rerereSettings);
    const result = await this.runner.runAsync(ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, PickWriter.LIMITS, signal));
    if (result.exit.code === 0)
      return;
    const text = `${result.output.toString(Resources.utf8Encoding)}${result.errors.toString(Resources.utf8Encoding)}`;
    const output = { text, source: UntrustedSource.Repository };
    if (Resources.pickConflictPattern.test(text))
      throw new PickStoppedException(output);
    await new StartedOperation(this.runner, folders, this.command, PickWriter.LIMITS, this.start, () => this.isOwnAsync(folders.gitFolder))
      .endAsync(output, result.endedAt, signal);
    if (Resources.pickEmptyPattern.test(text))
      throw new PickEmptyException(output);
    throw new GitFailedException(this.command, output);
  }

  // Whether the operation in progress is the one just started: of the same kind and commit, with no more commits to come, on the branch and commit it was started on,
  // which a failed one leaves.
  private async isOwnAsync(gitFolder: string): Promise<boolean> {
    const operation = await OperationReader.readAsync(gitFolder);
    if (operation?.kind !== this.kind || operation.from !== this.id || await FilePresence.existsAsync(path.join(gitFolder, Resources.sequencerFolder)))
      return false;
    await WriteGuard.requireBaseAsync(false);
    return true;
  }

  private async argumentsAsync(top: string, signal?: AbortSignal): Promise<readonly string[]> {
    if (this.isMerge)
      return Resources.mergeArguments;
    const commit = await this.readAsync(top, signal);
    const command = this.isRevert ? Resources.revertArguments : Resources.cherryPickArguments;
    return [...command, ...commit.isMerge ? Resources.mainlineArguments : []];
  }

  private async readAsync(top: string, signal?: AbortSignal): Promise<PickedCommit> {
    const gitArguments = new GitArguments([...Resources.pickCommitArguments, Resources.endOfOptions, this.id]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PickWriter.READ_LIMITS, signal));
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.logCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const [parents = "", subject = ""] = result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter);
    return new PickedCommit(parents.trim().split(Resources.space).length > 1, LogReader.toLine(subject.trimEnd()));
  }
}
