/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FileState, GitNames, type GitStatus, type StatusEntry, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { AmendNoCommitException } from "../exceptions/amend-no-commit.exception.ts";
import { AmendPushedException } from "../exceptions/amend-pushed.exception.ts";
import { CommitConflictsException } from "../exceptions/commit-conflicts.exception.ts";
import { CommitDuringOperationException } from "../exceptions/commit-during-operation.exception.ts";
import { CommitHookFailedException } from "../exceptions/commit-hook-failed.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { NothingStagedException } from "../exceptions/nothing-staged.exception.ts";
import { RequestTooLargeException } from "../exceptions/request-too-large.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { HooksReader } from "./hooks.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class CommitWriter implements IGitWrite {
  public readonly comparison: WriteComparison = WriteComparison.Index;
  public readonly undo: UndoMode = UndoMode.Refs;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly IDENT_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly IDENT: GitArguments = new GitArguments(Resources.identArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private static readonly UNSTAGED: readonly FileState[] = [FileState.Unmodified, FileState.Untracked, FileState.Ignored];
  private readonly runner: ProgramRunner;
  private readonly hooks: HooksReader;
  private readonly message: string;
  private readonly amend: boolean;

  public constructor(runner: ProgramRunner, hooks: HooksReader, message: string, amend: boolean = false) {
    this.runner = runner;
    this.hooks = hooks;
    this.message = message;
    this.amend = amend;
  }

  public get method(): string {
    return this.amend ? GitNames.amendMethod : GitNames.commitMethod;
  }

  public refuse(status: GitStatus): void {
    if (status.entries.some(t => !Object.isNull(t.conflict)))
      throw new CommitConflictsException();
    if (this.amend) {
      if (Object.isNull(status.head))
        throw new AmendNoCommitException();
      if (!Object.isNull(status.upstream) && !status.upstream.gone && status.upstream.ahead === 0)
        throw new AmendPushedException();
      return;
    }
    if (status.operation?.commitsUnchanged !== true && !status.entries.some(CommitWriter.isStaged))
      throw new NothingStagedException();
  }

  public takesStaged(): null {
    return null;
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    if (status.truncated)
      throw new RequestTooLargeException();
    if (!Object.isNull(status.operation))
      throw new CommitDuringOperationException();
    const ident = await this.runner.runAsync(ProgramRun.readGit(CommitWriter.IDENT, folders.top, CommitWriter.IDENT_LIMITS, signal));
    if (ident.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(CommitWriter.IDENT.values), { text: ident.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const hooks = await this.hooks.readAsync(folders.top, Resources.commitHooks, signal);
    const staged = status.entries.filter(CommitWriter.isStaged);
    return WritePermission.create(
      this.method,
      folders.top,
      this.amend ? Resources.formatAmendTitle(staged.length, status.branch) : Resources.formatCommitTitle(staged.length, status.branch),
      [
        { label: Resources.messageLabel, kind: PermissionDetailKind.AgentText, value: this.message, isBare: true },
        { label: Resources.filesLabel, kind: PermissionDetailKind.Code, value: staged.map(CommitWriter.lineOf).join(Resources.lineEnd), isBare: true },
        { label: Resources.authorLabel, kind: PermissionDetailKind.Text, value: Resources.formatAuthor(LogReader.toLine(ident.output.toString(Resources.utf8Encoding).replace(Resources.identTimePattern, ""))) },
        WritePermission.hooksDetail(hooks)
      ],
      ToolRisk.Medium,
      CommitWriter.OPTIONS);
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const isLong = this.message.length > Resources.messageArgumentLength;
    const gitArguments = new GitArguments([
      ...Resources.commitArguments, ...this.amend ? [Resources.amendOption] : [], isLong ? Resources.messageInputOption : Resources.formatMessageOption(this.message)
    ]);
    const run = ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, CommitWriter.LIMITS, signal);
    const result = await this.runner.runAsync(isLong ? run.withInput(Buffer.from(this.message, Resources.utf8Encoding)) : run);
    if (result.exit.code === 0)
      return;
    const output = { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository };
    const refusing = await this.hooks.readAsync(folders.top, Resources.refusingCommitHooks, signal);
    if (!Object.isNull(refusing) && refusing.length > 0 && CommitWriter.isHookRefusal(result, output.text))
      throw new CommitHookFailedException(output);
    throw new GitFailedException(Resources.commitCommand, output);
  }

  private static isHookRefusal(result: ProgramResult, errors: string): boolean {
    return result.exit.code === Resources.hookRefusedExitCode && result.output.length === 0 && !Resources.commitAbortedPattern.test(errors);
  }

  private static isStaged(entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && !CommitWriter.UNSTAGED.includes(entry.index);
  }

  private static lineOf(entry: StatusEntry): string {
    const letter = Resources.stateLetters[entry.index];
    const target = LogReader.withoutControls(entry.path);
    return Object.isNull(entry.originalPath) ? Resources.formatStagedLine(letter, target) : Resources.formatRenamedLine(letter, LogReader.withoutControls(entry.originalPath), target);
  }
}
