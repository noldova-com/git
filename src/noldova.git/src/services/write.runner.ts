/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { isDeepStrictEqual } from "node:util";

import "@noldova/context.core";
import { type IPermissionRequest, PermissionDecision, type PermissionOutcome } from "@noldova/desktop.runtime";
import { FailureCode, type GitJournalEntry, type GitSeenRepository, type GitStatus, UndoMode } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { RequestDeniedException } from "../exceptions/request-denied.exception.ts";
import { RequestExpiredException } from "../exceptions/request-expired.exception.ts";
import { RequestMovedException } from "../exceptions/request-moved.exception.ts";
import { RequestWithdrawnException } from "../exceptions/request-withdrawn.exception.ts";
import { RestoreRunningException } from "../exceptions/restore-running.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { UndoSettingsKeptException } from "../exceptions/undo-settings-kept.exception.ts";
import { WriteOutcomeUnknownException } from "../exceptions/write-outcome-unknown.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { INewRepositoryWrite } from "../interfaces/i-new-repository-write.ts";
import type { IWriteCall } from "../interfaces/i-write-call.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { IndexCopies } from "./index-copies.ts";
import type { Journal } from "./journal.ts";
import { OperationMark } from "./operation-mark.ts";
import type { RefSnapshotReader } from "./ref-snapshot.reader.ts";
import { StatusFingerprint } from "./status-fingerprint.ts";
import type { StatusReader } from "./status.reader.ts";
import { WriteGuard } from "./write-guard.ts";
import { WriteQueue } from "./write-queue.ts";
import type { WriteWork } from "./write-work.ts";

export class WriteRunner {
  private readonly statuses: StatusReader;
  private readonly onWriting: (top: string) => void;
  private readonly onWritten: (top: string) => void;
  private readonly isRestoring: (top: string) => boolean;
  private readonly snapshots: RefSnapshotReader;
  private readonly journal: Journal;
  private readonly work: WriteWork;
  private readonly vouchAsync: (top: string, basedOn: string, signal?: AbortSignal) => Promise<GitStatus | null>;
  private readonly queue: WriteQueue = new WriteQueue();

  public constructor(
    statuses: StatusReader, snapshots: RefSnapshotReader, journal: Journal, onWriting: (top: string) => void, onWritten: (top: string) => void,
    isRestoring: (top: string) => boolean, work: WriteWork,
    vouchAsync: (top: string, basedOn: string, signal?: AbortSignal) => Promise<GitStatus | null> = () => Promise.resolve(null)
  ) {
    this.statuses = statuses;
    this.snapshots = snapshots;
    this.journal = journal;
    this.onWriting = onWriting;
    this.onWritten = onWritten;
    this.isRestoring = isRestoring;
    this.work = work;
    this.vouchAsync = vouchAsync;
  }

  public async runAsync(folders: RepositoryFolders, basedOn: string, write: IGitWrite, call: IWriteCall | null, signal?: AbortSignal,
    recorded?: (after: RefSnapshot, status: GitStatus, entry: GitJournalEntry) => void, requireBound: () => Promise<void> = () => Promise.resolve(),
    seen: GitSeenRepository | null = null): Promise<void> {
    const asked = Object.isNull(call) ? null : { call, request: await this.askAsync(folders, basedOn, write, call, signal) };
    try {
      await this.queue.runAsync(folders.commonGitFolder, () => this.work.runAsync(write.method, folders.top, signal, async stoppable => {
        if (this.isRestoring(folders.top))
          throw new RestoreRunningException();
        const readAsync = (): Promise<GitStatus> => this.readAsync(folders, basedOn, write, stoppable, write.isVouchable === true, seen);
        // Both are read before the status, so what the last comparison finds unchanged is what the status was read on.
        const [index, operation] = await Promise.all([IndexCopies.markAsync(folders.gitFolder), OperationMark.readAsync(folders.gitFolder)]);
        const status = await readAsync();
        if (!Object.isNull(asked) && !isDeepStrictEqual(await write.requestAsync(folders, status, asked.call, stoppable), asked.request))
          throw new RequestMovedException();
        const before = await this.snapshots.readAsync(folders, RefSnapshot.readsIndex(write.undo), stoppable);
        await write.prepareAsync?.(folders, status, stoppable);
        let isSending = false;
        const requireBaseAsync = (withIndex: boolean): Promise<void> =>
          this.requireBaseAsync(folders, status, operation, withIndex ? index : undefined, requireBound, stoppable);
        const requireSeenAsync = async (): Promise<void> => {
          const comparison = !Object.isNull(seen) ? WriteComparison.Status : WriteRunner.isBasedOnStatus(write, folders) ? write.comparison : WriteComparison.Repository;
          if (comparison === WriteComparison.Index || comparison === WriteComparison.Head)
            await requireBaseAsync(comparison === WriteComparison.Index);
          else if (comparison !== WriteComparison.Repository) {
            await readAsync();
            // A status names an operation's kind and commit only, and what was seen names none.
            if (await OperationMark.readAsync(folders.gitFolder) !== operation)
              throw new StatusMovedException();
          }
        };
        try {
          await WriteGuard.runAsync(requireSeenAsync, () => requireBaseAsync(false), requireBound, () => {
            isSending = true;
            call?.markSending();
            this.onWriting(folders.top);
          }, () => write.runAsync(folders, status, stoppable));
          await this.recordAsync(folders, write, before, (after, entry) => recorded?.(after, status, entry));
        } catch (error) {
          if (!isSending) {
            // A read that fails once another repository, or none, is in the folder fails for that.
            if (!(error instanceof StatusMovedException))
              await requireBound();
            throw error;
          }
          if (error instanceof UndoSettingsKeptException || write.hasWritten === true)
            await this.recordAsync(folders, write, before);
          if (error instanceof UndoSettingsKeptException)
            throw error;
          if (stoppable.aborted || (error instanceof GitFailureException && error.code === FailureCode.TimedOut))
            throw new WriteOutcomeUnknownException(error);
          throw error;
        } finally {
          if (isSending)
            this.onWritten(folders.top);
        }
      }));
    } finally {
      write.times?.write();
    }
  }

  public async runNewAsync(write: INewRepositoryWrite, read: (folder: string) => Promise<RepositoryFolders>, signal?: AbortSignal): Promise<void> {
    await this.queue.runAsync(write.folder, () => this.work.runAsync(write.method, write.folder, signal, async stoppable => {
      this.onWriting(write.folder);
      try {
        await write.runAsync(stoppable);
        const folders = await read(write.folder);
        let after: RefSnapshot;
        try {
          after = await this.snapshots.readAsync(folders, false);
        } catch (error) {
          if (!(error instanceof GitFailureException))
            throw error;
          return;
        }
        this.journal.record(folders.commonGitFolder, folders.gitFolder, write.method, UndoMode.None, new RefSnapshot(null, after.head, after.refs, null), after);
      } finally {
        this.onWritten(write.folder);
      }
    }));
  }

  private async recordAsync(folders: RepositoryFolders, write: IGitWrite, before: RefSnapshot, recorded?: (after: RefSnapshot, entry: GitJournalEntry) => void): Promise<void> {
    let after: RefSnapshot;
    try {
      after = await this.snapshots.readAsync(folders, RefSnapshot.readsIndex(write.undo));
    } catch (error) {
      if (!(error instanceof GitFailureException))
        throw error;
      return;
    }
    // An undo puts the branches back to where they were before the write, which would take along what another program moved meanwhile.
    const isUndoable = !RefSnapshot.putsBranchesBack(write.undo) || (write.isOwn?.(before, after) ?? RefSnapshot.haveMovedOnly(before, after, [before.branch]));
    const entry = this.journal.record(folders.commonGitFolder, folders.gitFolder, write.method, isUndoable ? write.undo : UndoMode.None, before, after, write.checkpoint ?? null, write.dropped ?? null);
    recorded?.(after, entry);
  }

  private async askAsync(
    folders: RepositoryFolders,
    basedOn: string,
    write: IGitWrite,
    call: IWriteCall,
    signal?: AbortSignal): Promise<IPermissionRequest | null> {
    const request = await write.requestAsync(folders, await this.readAsync(folders, basedOn, write, signal), call, signal);
    if (!Object.isNull(request))
      WriteRunner.requireAllowed(await call.requestPermissionAsync(request));
    return request;
  }

  private async readAsync(folders: RepositoryFolders, basedOn: string, write: IGitWrite, signal?: AbortSignal, vouches: boolean = false,
    seen: GitSeenRepository | null = null): Promise<GitStatus> {
    const vouched = vouches ? await this.vouchAsync(folders.top, basedOn, signal) : null;
    const read = (): Promise<GitStatus> => this.statuses.readUncountedAsync(folders, signal);
    const status = vouched ?? await (Object.isUndefined(write.times) ? read() : write.times.timeAsync(Resources.statusStep, read));
    if (!Object.isNull(seen))
      WriteRunner.requireSeen(status, seen);
    else if (status.fingerprint !== basedOn && WriteRunner.isBasedOnStatus(write, folders)) {
      const taken = write.takesStaged?.(status);
      if (Object.isUndefined(taken) || !StatusFingerprint.isStillStaged(basedOn, status.fingerprint, taken))
        throw new StatusMovedException();
    }
    write.refuse(status);

    return status;
  }

  private async requireBaseAsync(folders: RepositoryFolders, status: GitStatus, operation: string, index: string | null | undefined,
    requireBound: () => Promise<void>, signal?: AbortSignal): Promise<void> {
    const [{ branch, head }, isStill, now] = await Promise.all([this.snapshots.readHeadAsync(folders, signal),
      Object.isUndefined(index) ? true : IndexCopies.isStillAsync(folders.gitFolder, index), OperationMark.readAsync(folders.gitFolder)]);
    if (branch === status.branch && head === status.head && isStill && now === operation)
      return;
    await requireBound();
    throw new StatusMovedException();
  }

  private static isBasedOnStatus(write: IGitWrite, folders: RepositoryFolders): boolean {
    return write.isBasedOnStatus?.(folders) ?? true;
  }

  // Each part the person saw is compared, also one that can't be read anymore. Where a push goes is the push's own to compare, since a status doesn't read it.
  private static requireSeen(status: GitStatus, seen: GitSeenRepository): void {
    if (!seen.isStill(status))
      throw new StatusMovedException();
  }

  private static requireAllowed(outcome: PermissionOutcome): void {
    if (outcome.isAllowed)
      return;
    if (outcome.decision === PermissionDecision.Expired)
      throw new RequestExpiredException();
    if (outcome.decision === PermissionDecision.Withdrawn)
      throw new RequestWithdrawnException();
    throw new RequestDeniedException();
  }
}
