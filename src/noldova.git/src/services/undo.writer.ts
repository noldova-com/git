/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import path from "node:path";

import "@noldova/context.core";
import { type IPermissionDetail, type IPermissionRequest, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FailureCode, FileState, GitNames, type GitJournalEntry, type GitRefMove, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { CheckpointGoneException } from "../exceptions/checkpoint-gone.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { UndoBranchCheckedOutException } from "../exceptions/undo-branch-checked-out.exception.ts";
import { UndoDuringOperationException } from "../exceptions/undo-during-operation.exception.ts";
import { UndoMovedException } from "../exceptions/undo-moved.exception.ts";
import { UndoNotPossibleException } from "../exceptions/undo-not-possible.exception.ts";
import { UndoOtherWorktreeException } from "../exceptions/undo-other-worktree.exception.ts";
import { UndoPathsChangedException } from "../exceptions/undo-paths-changed.exception.ts";
import { UndoSettingsKeptException } from "../exceptions/undo-settings-kept.exception.ts";
import { UndoUnknownException } from "../exceptions/undo-unknown.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { NameMatching } from "../models/name-matching.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WritePermission } from "../models/write-permission.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import type { CheckpointStore } from "./checkpoint-store.ts";
import { FilePresence } from "./file-presence.ts";
import { IndexCopies } from "./index-copies.ts";
import type { Journal } from "./journal.ts";
import { PathFingerprints } from "./path-fingerprints.ts";
import type { ProgramRunner } from "./program-runner.ts";
import type { RefSnapshotReader } from "./ref-snapshot.reader.ts";
import { StatusReader } from "./status.reader.ts";
import { WorktreesReader } from "./worktrees.reader.ts";
import { WriteGuard } from "./write-guard.ts";

export class UndoWriter implements IGitWrite {
  public readonly comparison: WriteComparison = WriteComparison.Head;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly LIST_LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.gitReadMilliseconds);
  private static readonly OPTIONS: readonly PermissionOption[] = [PermissionOption.AllowOnce, PermissionOption.Deny];
  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;
  private readonly snapshots: RefSnapshotReader;
  private readonly journal: Journal;
  private readonly checkpoints: CheckpointStore;
  private readonly worktrees: WorktreesReader;
  private readonly statuses: StatusReader;
  private readonly id: string;
  private readonly beginWriting: () => void;

  public readonly method: string = GitNames.undoMethod;
  public readonly undo: UndoMode = UndoMode.None;

  // beginWriting runs just before the undo's first write, so a cancel can stop it only until then.
  public constructor(runner: ProgramRunner, databases: AppDatabases, snapshots: RefSnapshotReader, journal: Journal, checkpoints: CheckpointStore, id: string,
    beginWriting: () => void = () => undefined) {
    this.runner = runner;
    this.databases = databases;
    this.snapshots = snapshots;
    this.journal = journal;
    this.checkpoints = checkpoints;
    this.worktrees = new WorktreesReader(runner);
    this.statuses = new StatusReader(runner, databases);
    this.id = id;
    this.beginWriting = beginWriting;
  }

  public isBasedOnStatus(folders: RepositoryFolders): boolean {
    return this.journal.find(folders.commonGitFolder, this.id)?.undo !== UndoMode.Checkpoint;
  }

  public refuse(status: GitStatus): void {
    if (!Object.isNull(status.operation))
      throw new UndoDuringOperationException();
  }

  public async requestAsync(folders: RepositoryFolders, status: GitStatus, _call: unknown): Promise<IPermissionRequest | null> {
    const entry = this.entryOf(folders, status);
    return WritePermission.create(
      GitNames.undoMethod,
      folders.top,
      Resources.formatUndoTitle(entry.method),
      UndoWriter.detailsOf(entry),
      ToolRisk.High,
      UndoWriter.OPTIONS);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const entry = this.entryOf(folders, status);
    if (entry.undo === UndoMode.Checkpoint) {
      if (UndoWriter.hasChangedPaths(entry, status))
        throw new UndoPathsChangedException();
      await this.restoreAsync(folders, entry, signal, async () => {
        if (UndoWriter.hasChangedPaths(entry, await this.statuses.readUncountedAsync(folders, signal)))
          throw new UndoPathsChangedException();
        await WriteGuard.requireAsync();
        this.beginWriting();
      });
      this.journal.remove(folders.commonGitFolder, entry.id);
      return;
    }
    const now = await this.snapshots.readAsync(folders, RefSnapshot.readsIndex(entry.undo), signal);
    if (!UndoWriter.isUnmoved(entry, now))
      throw new UndoMovedException(UndoWriter.areRefsUnmoved(entry, now) ? Resources.undoIndexMoved : Resources.undoMoved);
    // The snapshot's read of the index may write its file, so what counts from here on is the file after it.
    const index = await IndexCopies.markAsync(folders.gitFolder);
    const requireIndexAsync = async (): Promise<void> => {
      if (await IndexCopies.markAsync(folders.gitFolder) !== index)
        throw new UndoMovedException(Resources.undoIndexMoved);
    };
    if (entry.undo === UndoMode.Stash) {
      await this.popAsync(folders, status, String(entry.checkpoint), signal);
      this.journal.remove(folders.commonGitFolder, entry.id);
      return;
    }
    if (entry.undo === UndoMode.StashApply || entry.undo === UndoMode.StashDrop) {
      await this.unstashAsync(folders, entry, requireIndexAsync, signal);
      this.journal.remove(folders.commonGitFolder, entry.id);
      return;
    }
    const rename = UndoWriter.renameBackOf(entry);
    const head = UndoWriter.headMoveOf(entry);
    const rest = !Object.isNull(rename) ? []
      : entry.undo === UndoMode.Mixed || entry.undo === UndoMode.Keep ? entry.moves.filter(t => t !== head)
      : entry.undo === UndoMode.Switch ? entry.moves.filter(t => t.name !== Resources.headRevision)
      : entry.moves;
    await this.refuseCheckedOutAsync(folders, rest, entry.branchAfter, signal);
    this.beginWriting();
    if (entry.undo === UndoMode.Index)
      await this.runGitAsync(folders, [...Resources.readTreeArguments, String(entry.indexBefore)], signal, "", requireIndexAsync);
    if (!Object.isNull(rename))
      await this.runGitAsync(folders, rename, signal);
    else if (entry.undo === UndoMode.Mixed || entry.undo === UndoMode.Keep)
      await this.runGitAsync(folders, [...Resources.resetArguments, Resources.resetOptionOf(entry.undo), UndoWriter.resetTargetOf(head)], signal);
    else if (entry.undo === UndoMode.Switch)
      await this.runGitAsync(folders, UndoWriter.switchBackOf(entry, now), signal);
    const unsettled = Object.isNull(rename) ? this.unsettledOf(entry, rest, now) : [];
    if (rest.length > 0)
      await this.runGitAsync(folders, Resources.updateRefsArguments, signal, rest.map(t => UndoWriter.commandOf(t)).join(""));
    this.journal.remove(folders.commonGitFolder, entry.id);
    await this.removeSettingsAsync(folders, unsettled, signal);
  }

  private unsettledOf(entry: GitJournalEntry, deleted: readonly GitRefMove[], now: RefSnapshot): string[] {
    const settled = this.journal.settledBeforeOf(entry.id);
    const has = now.settings;
    return Object.isNull(settled) || Object.isNull(has) ? [] : RefSnapshot.madeBranchesOf(deleted).filter(t => has.has(t) && !settled.includes(t));
  }

  private async removeSettingsAsync(folders: RepositoryFolders, branches: readonly string[], signal?: AbortSignal): Promise<void> {
    const refused: string[] = [];
    const errors: string[] = [];
    let stopped: number | null = null;
    for (const [index, branch] of branches.entries()) {
      const result = await this.removeSectionAsync(folders, branch, signal);
      if (Object.isNull(result)) {
        stopped = index;
        break;
      }
      if (result.exit.code !== 0) {
        refused.push(branch);
        errors.push(result.errors.toString(Resources.utf8Encoding));
      }
    }
    const left = Object.isNull(stopped) ? [] : await this.stillSetOfAsync(folders, branches.slice(stopped));
    UndoWriter.throwIfKept(branches.filter(t => refused.includes(t) || left.includes(t)), errors);
  }

  private static throwIfKept(kept: readonly string[], errors: readonly string[]): void {
    if (kept.length > 0)
      throw new UndoSettingsKeptException(kept, { text: errors.join(""), source: UntrustedSource.Repository });
  }

  private async stillSetOfAsync(folders: RepositoryFolders, branches: readonly string[]): Promise<readonly string[]> {
    const settings = await this.readSettingsAsync(folders);
    return Object.isNull(settings) ? branches : branches.filter(t => settings.has(t));
  }

  private async readSettingsAsync(folders: RepositoryFolders): Promise<ReadonlySet<string> | null> {
    try {
      return (await this.snapshots.readAsync(folders, false)).settings;
    } catch (error) {
      if (!(error instanceof GitFailureException))
        throw error;
      return null;
    }
  }

  private async removeSectionAsync(folders: RepositoryFolders, branch: string, signal?: AbortSignal): Promise<ProgramResult | null> {
    try {
      return await this.runGitResultAsync(folders, [...Resources.removeSectionArguments, Resources.formatBranchSettings(branch)], signal);
    } catch (error) {
      if (signal?.aborted === true || (error instanceof GitFailureException && error.code === FailureCode.TimedOut))
        return null;
      throw error;
    }
  }

  private async refuseChangedSinceAsync(top: string, applied: ReadonlyMap<string, string | null>, signal?: AbortSignal): Promise<void> {
    const unread = [...applied].filter(([, fingerprint]) => fingerprint === Resources.unreadFingerprint).map(([relative]) => relative);
    if (unread.length > 0)
      throw new UndoPathsChangedException(Resources.formatUndoApplyPathsUnread(unread));
    const changed = await PathFingerprints.changedAsync(top, applied, this.databases, signal);
    if (changed.length > 0)
      throw new UndoPathsChangedException(Resources.formatUndoApplyPathsChanged(changed));
  }

  private async refuseCheckedOutAsync(folders: RepositoryFolders, moves: readonly GitRefMove[], own: string | null, signal?: AbortSignal): Promise<void> {
    const branches = moves.filter(t => t.name.startsWith(Resources.branchRefsPrefix)).map(t => t.name.slice(Resources.branchRefsPrefix.length));
    if (branches.length === 0)
      return;
    const here = path.resolve(folders.top);
    for (const worktree of (await this.worktrees.readAsync(folders.top, signal)).worktrees)
      if (!Object.isNull(worktree.branch) && branches.includes(worktree.branch) && (worktree.branch !== own || path.relative(path.resolve(worktree.path), here) !== ""))
        throw new UndoBranchCheckedOutException(worktree.branch, worktree.path);
  }

  // Puts the entry's paths back from its checkpoint; once the checkpoint is gone, the entry can never be undone, so it
  // leaves the journal and Undo no longer offers it.
  private async restoreAsync(folders: RepositoryFolders, entry: GitJournalEntry, signal: AbortSignal | undefined, beforeRestore: () => Promise<void>): Promise<void> {
    try {
      await this.checkpoints.restoreAsync(folders.top, String(entry.checkpoint), entry.paths, signal, beforeRestore);
    } catch (error) {
      if (error instanceof CheckpointGoneException)
        this.journal.remove(folders.commonGitFolder, entry.id);
      throw error;
    }
  }

  private async unstashAsync(folders: RepositoryFolders, entry: GitJournalEntry, requireIndexAsync: () => Promise<void>, signal?: AbortSignal): Promise<void> {
    if (entry.undo === UndoMode.StashApply) {
      const applied = this.journal.appliedOf(entry.id);
      if (Object.isNull(applied))
        throw new UndoPathsChangedException(Resources.undoApplyUnread);
      await this.refuseChangedSinceAsync(folders.top, applied, signal);
      await this.restoreAsync(folders, entry, signal, async () => {
        await this.refuseChangedSinceAsync(folders.top, applied, signal);
        await WriteGuard.requireAsync(requireIndexAsync);
        this.beginWriting();
      });
      await this.runGitAsync(folders, [...Resources.readTreeArguments, String(entry.indexBefore)], signal);
    }
    if (Object.isNull(entry.stash))
      return;
    const values = Resources.formatStashSubjectArguments(entry.stash);
    const subject = await this.runner.runAsync(ProgramRun.readGit(new GitArguments(values), folders.top, UndoWriter.READ_LIMITS, signal));
    if (subject.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(values), { text: subject.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    if (entry.undo === UndoMode.StashDrop)
      this.beginWriting();
    await this.runGitAsync(folders, [...Resources.stashStoreArguments, subject.output.toString(Resources.utf8Encoding).replace(Resources.lineEndPattern, ""), entry.stash], signal);
  }

  private async popAsync(folders: RepositoryFolders, status: GitStatus, id: string, signal?: AbortSignal): Promise<void> {
    // Git pops the newest stash, which another worktree's stash replaces, so it is compared last too.
    const requireNewestAsync = async (): Promise<void> => {
      const values = Resources.formatStashCheckArguments(id);
      const read = await this.runner.runAsync(ProgramRun.readGit(new GitArguments(values), folders.top, UndoWriter.READ_LIMITS, signal));
      const [stash, head, base] = read.output.toString(Resources.utf8Encoding).split(Resources.lineEnd);
      if (read.exit.code !== 0 || stash !== id || head !== base)
        throw new UndoMovedException();
    };
    await requireNewestAsync();
    if (status.entries.length > 0 || await this.isUntrackedInTheWayAsync(folders, id, signal))
      throw new UndoMovedException(Resources.undoStashInTheWay);
    this.beginWriting();
    await this.runGitAsync(folders, Resources.stashPopArguments, signal, "", requireNewestAsync);
  }

  private async isUntrackedInTheWayAsync(folders: RepositoryFolders, id: string, signal?: AbortSignal): Promise<boolean> {
    const parent = new GitArguments(Resources.formatStashUntrackedParentArguments(id));
    if ((await this.runner.runAsync(ProgramRun.readGit(parent, folders.top, UndoWriter.READ_LIMITS, signal))).exit.code !== 0)
      return false;
    const values = Resources.formatStashUntrackedArguments(id);
    const tree = await this.runner.runAsync(ProgramRun.readGit(new GitArguments(values), folders.top, UndoWriter.LIST_LIMITS, signal));
    if (tree.isTruncated || tree.exit.code !== 0)
      return true;
    const top: string = path.resolve(folders.top);
    for (const name of tree.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter).filter(t => t.length > 0))
      if (await UndoWriter.isTakenAsync(top, path.join(top, name)))
        return true;
    return false;
  }

  private static async isTakenAsync(top: string, file: string): Promise<boolean> {
    for (let at = file; at.length > top.length; at = path.dirname(at)) {
      const entry = await FilePresence.entryAsync(at);
      if (!Object.isNull(entry))
        return at === file || !entry.isDirectory();
    }
    return false;
  }

  private static detailsOf(entry: GitJournalEntry): readonly IPermissionDetail[] {
    if (entry.undo === UndoMode.Stash)
      return [{ label: Resources.stashLabel, kind: PermissionDetailKind.Code, value: String(entry.checkpoint) }];
    if (entry.undo === UndoMode.StashDrop)
      return [{ label: Resources.stashLabel, kind: PermissionDetailKind.Code, value: String(entry.stash) }];
    return entry.undo === UndoMode.Checkpoint || entry.undo === UndoMode.StashApply
      ? [{ label: Resources.pathsLabel, kind: PermissionDetailKind.Code, value: entry.paths.join(Resources.lineEnd) }]
      : [{ label: Resources.refsLabel, kind: PermissionDetailKind.Code, value: entry.moves.map(t => UndoWriter.lineOf(t)).join(Resources.lineEnd) },
        ...entry.method === GitNames.deleteBranchMethod ? [{ label: Resources.noteLabel, kind: PermissionDetailKind.Text, value: Resources.deletedBranchSettingsNote }] : []];
  }

  private entryOf(folders: RepositoryFolders, status: GitStatus): GitJournalEntry {
    const entry = this.journal.find(folders.commonGitFolder, this.id);
    if (Object.isNull(entry))
      throw new UndoUnknownException();
    if (entry.undo === UndoMode.None)
      throw new UndoNotPossibleException();
    if (entry.undo !== UndoMode.StashApply && status.entries.some(t => !Object.isNull(t.conflict)))
      throw new UndoDuringOperationException();
    if (UndoWriter.isOfWorktree(entry) && this.journal.worktreeOf(entry.id) !== folders.gitFolder)
      throw new UndoOtherWorktreeException();
    return entry;
  }

  private static isOfWorktree(entry: GitJournalEntry): boolean {
    return (entry.undo !== UndoMode.Refs && entry.undo !== UndoMode.StashDrop) || entry.moves.some(t => t.name === Resources.headRevision);
  }

  private async runGitAsync(folders: RepositoryFolders, values: readonly string[], signal?: AbortSignal, input: string = "",
    compare: () => Promise<void> = () => Promise.resolve()): Promise<void> {
    const result = await this.runGitResultAsync(folders, values, signal, input, compare);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(values), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private async runGitResultAsync(folders: RepositoryFolders, values: readonly string[], signal?: AbortSignal, input: string = "",
    compare: () => Promise<void> = () => Promise.resolve()): Promise<ProgramResult> {
    const run = ProgramRun.writeGit(new GitArguments(values), folders.top, folders.gitFolder, folders.commonGitFolder, UndoWriter.LIMITS, signal);
    return await this.runner.runAsync(run.withInput(Buffer.from(input, Resources.utf8Encoding)).comparing(compare));
  }

  private static hasChangedPaths(entry: GitJournalEntry, status: GitStatus): boolean {
    const names = new NameMatching(true, true);
    const paths = new Set(entry.paths.map(t => names.keyOf(t)));
    return status.entries.some(t => t.worktree !== FileState.Unmodified && paths.has(names.keyOf(t.path)));
  }

  private static isUnmoved(entry: GitJournalEntry, now: RefSnapshot): boolean {
    return UndoWriter.areRefsUnmoved(entry, now) && (!RefSnapshot.readsIndex(entry.undo) || now.index === entry.indexAfter);
  }

  private static areRefsUnmoved(entry: GitJournalEntry, now: RefSnapshot): boolean {
    return (!UndoWriter.isOfBranch(entry) || now.branch === entry.branchAfter) && entry.moves.every(t => now.valueOf(t.name) === t.after);
  }

  private static isOfBranch(entry: GitJournalEntry): boolean {
    return UndoWriter.isOfWorktree(entry) || !Object.isNull(UndoWriter.headMoveOf(entry));
  }

  private static headMoveOf(entry: GitJournalEntry): GitRefMove | null {
    const name = Object.isNull(entry.branchAfter) ? Resources.headRevision : Resources.formatBranchRef(entry.branchAfter);
    return entry.moves.find(t => t.name === name) ?? null;
  }

  private static resetTargetOf(head: GitRefMove | null): string {
    if (Object.isNull(head) || Object.isNull(head.before))
      throw new UndoNotPossibleException();
    return head.before;
  }

  private static switchBackOf(entry: GitJournalEntry, now: RefSnapshot): readonly string[] {
    if (!Object.isNull(entry.branch))
      return [...Resources.switchBackArguments, Resources.endOfOptions, entry.branch];
    const detached = entry.moves.find(t => t.name === Resources.headRevision)?.before ?? now.head;
    if (Object.isNull(detached))
      throw new UndoNotPossibleException();
    return [...Resources.switchBackArguments, Resources.detachOption, Resources.endOfOptions, detached];
  }

  private static renameBackOf(entry: GitJournalEntry): readonly string[] | null {
    if (entry.method !== GitNames.renameBranchMethod)
      return null;
    const from = entry.moves.find(t => Object.isNull(t.before) && t.name.startsWith(Resources.branchRefsPrefix));
    const to = entry.moves.find(t => Object.isNull(t.after) && t.name.startsWith(Resources.branchRefsPrefix));
    if (Object.isUndefined(from) || Object.isUndefined(to))
      return null;
    return [...Resources.renameBranchArguments, from.name.slice(Resources.branchRefsPrefix.length), to.name.slice(Resources.branchRefsPrefix.length)];
  }

  private static commandOf(move: GitRefMove): string {
    if (Object.isNull(move.before))
      return Resources.formatDeleteRefCommand(move.name, String(move.after));
    if (Object.isNull(move.after))
      return Resources.formatCreateRefCommand(move.name, move.before);
    return Resources.formatUpdateRefCommand(move.name, move.before, move.after);
  }

  private static lineOf(move: GitRefMove): string {
    return Resources.formatRefMoveLine(move.name, move.after, move.before);
  }
}
