/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FileState, GitNames, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { AlreadyOnBranchException } from "../exceptions/already-on-branch.exception.ts";
import { BranchCheckedOutException } from "../exceptions/branch-checked-out.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { SwitchChangesInTheWayException } from "../exceptions/switch-changes-in-the-way.exception.ts";
import { SwitchDuringOperationException } from "../exceptions/switch-during-operation.exception.ts";
import { SwitchNoBranchException } from "../exceptions/switch-no-branch.exception.ts";
import { SwitchRemoteAmbiguousException } from "../exceptions/switch-remote-ambiguous.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Required } from "../models/required.ts";
import { SwitchTarget } from "../models/switch-target.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { CheckoutRisksReader } from "./checkout-risks.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RefIdReader } from "./ref-id.reader.ts";

export class BranchSwitchWriter implements IGitWrite {
  public readonly method: string = GitNames.switchBranchMethod;
  public readonly undo: UndoMode = UndoMode.Switch;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.checkoutMilliseconds);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly REMOTES: GitArguments = new GitArguments(Resources.remotesArguments);
  private static readonly DEFAULT_REMOTE: GitArguments = new GitArguments(Resources.defaultRemoteArguments);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly risks: CheckoutRisksReader;
  private readonly name: string;
  private readonly commit: string | null;
  private readonly remoteBranch: string | null;
  private readonly refs: RefIdReader;
  // What the person was asked about, which is what the switch then goes to.
  private asked: SwitchTarget | null = null;
  // The commit git was told to switch to.
  private reached: string | null = null;

  public constructor(runner: ProgramRunner, risks: CheckoutRisksReader, name: string, commit: string | null = null, remoteBranch: string | null = null) {
    this.runner = runner;
    this.risks = risks;
    this.name = name;
    this.commit = commit;
    this.remoteBranch = remoteBranch;
    this.refs = new RefIdReader(runner);
  }

  public refuse(status: GitStatus): void {
    if (!Object.isNull(status.operation))
      throw new SwitchDuringOperationException();
    if (status.branch === this.name)
      throw new AlreadyOnBranchException(this.name);
  }

  public isOwn(before: RefSnapshot, after: RefSnapshot): boolean {
    return RefSnapshot.isSwitch(before, after, this.name, this.reached);
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown, signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const unstaged = status.entries.filter(t => t.worktree !== FileState.Unmodified).length;
    const [risks, target] = await Promise.all([
      this.risks.readAsync(folders.top, Resources.checkoutHooks, Resources.moveHooks, signal),
      this.targetAsync(folders.top, signal)
    ]);
    this.asked ??= target;
    return WritePermission.create(
      GitNames.switchBranchMethod,
      folders.top,
      Object.isNull(target.tracked) ? Resources.formatSwitchTitle(status.branch, this.name) : Resources.formatSwitchNewTitle(status.branch, this.name, target.tracked),
      [
        { label: Resources.changesLabel, kind: PermissionDetailKind.Text, value: Resources.formatUnstagedStay(unstaged, status.truncated), isBare: true },
        WritePermission.hooksDetail(risks.hooks),
        ...risks.filters.length === 0 ? [] : [WritePermission.filtersDetail(risks.filters)]
      ],
      ToolRisk.Medium,
      BranchSwitchWriter.OPTIONS);
  }

  // The branch git switches to: the remote's that was chosen, while there is no local one of the name, or else the local one, or else the remote's it makes one from.
  // One that was shown with its commit has to be there, at that commit. A remote's that was chosen is that one or none: never a local one, nor another remote's.
  private async targetAsync(top: string, signal?: AbortSignal): Promise<SwitchTarget> {
    const local = await this.refs.readAsync(top, Resources.formatBranchRef(this.name), signal);
    if (!Object.isNull(this.remoteBranch)) {
      if (!Object.isNull(local))
        throw new StatusMovedException();
      const remote = await this.refs.readAsync(top, `${Resources.remoteRefsPrefix}${this.remoteBranch}`, signal);
      if (Object.isNull(remote) && Object.isNull(this.commit))
        throw new SwitchNoBranchException(this.remoteBranch);
      if (Object.isNull(remote) || remote.id !== (this.commit ?? remote.id))
        throw new StatusMovedException();
      return new SwitchTarget(remote, this.remoteBranch);
    }
    if (!Object.isNull(this.commit) && local?.id !== this.commit)
      throw new StatusMovedException();
    if (!Object.isNull(local))
      return new SwitchTarget(local, null);
    const remotes = BranchSwitchWriter.linesOf(await this.readAsync(BranchSwitchWriter.REMOTES, top, signal));
    const found = (await Promise.all(remotes.map(async t => [t, await this.refs.readAsync(top, Resources.formatRemoteBranchRef(t, this.name), signal)] as const)))
      .flatMap(([remote, target]) => Object.isNull(target) ? [] : [[remote, target] as const]);
    const preferred = found.length > 1 ? await this.readDefaultRemoteAsync(top, signal) : null;
    const chosen = found.length > 1 ? found.find(([remote]) => remote === preferred) : found.at(0);
    if (Object.isUndefined(chosen))
      throw found.length === 0 ? new SwitchNoBranchException(this.name) : new SwitchRemoteAmbiguousException(this.name, found.map(([remote]) => remote));
    return new SwitchTarget(chosen[1], `${Resources.formatRemotePrefix(chosen[0])}${this.name}`);
  }

  private async readDefaultRemoteAsync(top: string, signal?: AbortSignal): Promise<string | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(BranchSwitchWriter.DEFAULT_REMOTE, top, BranchSwitchWriter.READ_LIMITS, signal));
    if (result.exit.code === Resources.configNotFoundExitCode)
      return null;
    if (result.exit.code !== 0 || result.isTruncated)
      throw BranchSwitchWriter.failureOf(BranchSwitchWriter.DEFAULT_REMOTE, result.errors);
    return result.output.toString(Resources.utf8Encoding).replace(Resources.lineEndPattern, "");
  }

  private async readAsync(gitArguments: GitArguments, top: string, signal?: AbortSignal): Promise<string> {
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, BranchSwitchWriter.READ_LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw BranchSwitchWriter.failureOf(gitArguments, result.errors);
    return result.output.toString(Resources.utf8Encoding);
  }

  private static failureOf(gitArguments: GitArguments, errors: Buffer): GitFailedException {
    return new GitFailedException(Resources.formatGitCommand(gitArguments.values), { text: errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private static linesOf(output: string): string[] {
    return output.split(Resources.lineEnd).filter(t => t.length > 0);
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const target = this.asked ?? await this.targetAsync(folders.top, signal);
    this.reached = target.branch.id;
    const gitArguments = new GitArguments(Object.isNull(target.tracked) ? [Resources.switchCommand, this.name]
      : [Resources.switchCommand, Resources.createOption, this.name, Resources.trackOption, target.branch.ref]);
    // Git takes the branch by its name, so which one that is, and its commit, are compared right before.
    const result = await this.runner.runAsync(ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, BranchSwitchWriter.LIMITS, signal)
      .comparing(async () => {
        if (!SwitchTarget.areSame(await this.targetAsync(folders.top, signal), target))
          throw new StatusMovedException();
      }));
    if (result.exit.code === 0)
      return;
    const errors = result.errors.toString(Resources.utf8Encoding);
    const output = { text: errors, source: UntrustedSource.Repository };
    const overwritten = Resources.overwrittenByCheckoutPattern.exec(errors.replaceAll(Resources.crlf, Resources.lineEnd));
    if (!Object.isNull(overwritten)) {
      const paths = Required.at(overwritten, 1, Resources.switchCommand, Resources.overwrittenPathsPart).split(Resources.lineEnd).filter(t => t.length > 0).map(t => LogReader.toLine(t.slice(1)));
      throw new SwitchChangesInTheWayException(paths, output);
    }
    if (Resources.checkedOutPattern.test(errors))
      throw new BranchCheckedOutException(this.name, output);
    throw new GitFailedException(Resources.switchCommand, output);
  }
}
