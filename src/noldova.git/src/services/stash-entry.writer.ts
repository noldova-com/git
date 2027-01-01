/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { GitNames, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CapturedChange } from "../enums/captured-change.ts";
import { WriteComparison } from "../enums/write-comparison.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { PickDuringOperationException } from "../exceptions/pick-during-operation.exception.ts";
import { StashGoneException } from "../exceptions/stash-gone.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WriteCheckpoint } from "../models/write-checkpoint.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import type { CheckpointStore } from "./checkpoint-store.ts";
import { PathFingerprints } from "./path-fingerprints.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RefIdReader } from "./ref-id.reader.ts";
import { StashParentsReader } from "./stash-parents.reader.ts";
import { StoredNamesReader } from "./stored-names.reader.ts";

export class StashEntryWriter implements IGitWrite {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly LIST_LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.gitReadMilliseconds);
  private static readonly IDS: GitArguments = new GitArguments(Resources.stashIdsArguments);
  private static readonly UNMERGED: GitArguments = new GitArguments(Resources.unmergedArguments);
  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;
  private readonly checkpoints: CheckpointStore;
  private readonly names: StoredNamesReader;
  private readonly parents: StashParentsReader;
  private readonly refs: RefIdReader;
  private readonly id: string;
  private restorable: boolean = true;

  public readonly method: string;
  public checkpoint: IWriteCheckpoint | null = null;
  public dropped: string | null = null;

  public constructor(runner: ProgramRunner, databases: AppDatabases, checkpoints: CheckpointStore, method: string, id: string) {
    this.runner = runner;
    this.databases = databases;
    this.checkpoints = checkpoints;
    this.names = new StoredNamesReader(runner);
    this.parents = new StashParentsReader(runner);
    this.refs = new RefIdReader(runner);
    this.method = method;
    this.id = id;
  }

  public get undo(): UndoMode {
    if (this.isDrop)
      return UndoMode.StashDrop;
    return this.restorable ? UndoMode.StashApply : UndoMode.None;
  }

  // A drop touches neither the files nor what is staged, which an undo of an apply puts back.
  public get comparison(): WriteComparison {
    return this.isDrop ? WriteComparison.Head : WriteComparison.Index;
  }

  private get isDrop(): boolean {
    return this.method === GitNames.stashDropMethod;
  }

  public refuse(status: GitStatus): void {
    if (!this.isDrop && (status.entries.some(t => !Object.isNull(t.conflict)) || !Object.isNull(status.operation)))
      throw new PickDuringOperationException();
  }

  // A drop compares the stash itself, while an applied stash changes files.
  public takesStaged(): readonly string[] | undefined {
    return this.isDrop ? [] : undefined;
  }

  public requestAsync(): Promise<IPermissionRequest | null> {
    return Promise.resolve(null);
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    if (this.isDrop) {
      await this.dropAsync(folders, signal);
      return;
    }
    await this.indexAsync(folders, signal);
    const paths = await this.pathsAsync(folders, signal);
    const stored = paths.length === 0 ? [] : await this.names.readAsync(folders.top, paths, new Set(), signal);
    // Read before the checkpoint and compared right before git starts, so the checkpoint holds what the files held then.
    const held = await PathFingerprints.readAsync(folders.top, stored, this.databases, signal);
    const checkpoint = stored.length === 0 || !this.checkpoints.isAvailable ? null : await this.checkpoints.captureAsync(folders.top, Resources.stashApplyLabel, stored, CapturedChange.StashApply, signal);
    this.restorable = !Object.isNull(checkpoint);
    this.checkpoint = Object.isNull(checkpoint) ? null : new WriteCheckpoint(checkpoint, stored);
    const applied = await this.writeAsync(folders, [...Resources.stashApplyArguments, this.id], signal, async () => {
      await this.indexAsync(folders, signal);
      if ((await PathFingerprints.changedAsync(folders.top, held, this.databases, signal)).length > 0)
        throw new StatusMovedException();
    });
    if (applied.exit.code !== 0 && !await this.isConflictedAsync(folders, signal))
      throw StashEntryWriter.failureOf(Resources.stashApplyArguments, applied);
    if (!Object.isNull(this.checkpoint))
      this.checkpoint = new WriteCheckpoint(this.checkpoint.id, this.checkpoint.paths, await PathFingerprints.readAsync(folders.top, stored, this.databases, signal));
    if (applied.exit.code !== 0)
      return;
    if (this.method === GitNames.stashPopMethod)
      await this.dropAppliedAsync(folders, signal);
  }

  // One that is gone once its changes are in the files was dropped by another program, which is what was left to do.
  private async dropAppliedAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    try {
      await this.dropAsync(folders, signal);
    } catch (error) {
      if (!(error instanceof StashGoneException))
        throw error;
    }
  }

  // Git drops a stash by its place in the list, which another worktree's stash shifts, so the place is compared last and read again once it is another one's.
  private async dropAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    let place = await this.indexAsync(folders, signal);
    let dropped: ProgramResult | null = null;
    while (Object.isNull(dropped)) {
      const named = place;
      try {
        dropped = await this.writeAsync(folders, [...Resources.stashDropArguments, Resources.formatStashEntry(named)], signal, async () => {
          place = await this.indexAsync(folders, signal);
          if (place !== named)
            throw new StatusMovedException();
        });
      } catch (error) {
        if (!(error instanceof StatusMovedException) || place === named)
          throw error;
      }
    }
    if (dropped.exit.code !== 0)
      throw StashEntryWriter.failureOf(Resources.stashDropArguments, dropped);
    this.dropped = this.undo === UndoMode.None ? null : this.id;
  }

  private async indexAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<number> {
    const result = await this.readAsync(folders, StashEntryWriter.IDS, StashEntryWriter.LIST_LIMITS, signal);
    // What a list that failed or was cut holds is never taken. Git fails for the list of no stash at all too, which only the ref's being gone tells.
    if (result.exit.code !== 0 || result.isTruncated)
      throw Object.isNull(await this.refs.readAsync(folders.top, Resources.stashRef, signal)) ? new StashGoneException() : StashEntryWriter.failureOf(Resources.stashIdsArguments, result);
    const index = result.output.toString(Resources.utf8Encoding).split(Resources.lineEnd).indexOf(this.id);
    if (index < 0)
      throw new StashGoneException();
    return index;
  }

  private async pathsAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<readonly string[]> {
    const changed = await this.namesAsync(folders, Resources.formatStashPathsArguments(this.id), signal);
    const added = await this.parents.hasUntrackedAsync(folders.top, this.id, signal) ? await this.namesAsync(folders, Resources.formatStashUntrackedArguments(this.id), signal) : [];
    return [...new Set([...changed, ...added])];
  }

  private async namesAsync(folders: RepositoryFolders, values: readonly string[], signal?: AbortSignal): Promise<readonly string[]> {
    const result = await this.readAsync(folders, new GitArguments(values), StashEntryWriter.LIST_LIMITS, signal);
    if (result.exit.code !== 0 || result.isTruncated)
      throw StashEntryWriter.failureOf(values, result);
    return result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter).filter(t => t.length > 0);
  }

  private async isConflictedAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<boolean> {
    const result = await this.readAsync(folders, StashEntryWriter.UNMERGED, StashEntryWriter.LIST_LIMITS, signal);
    return result.exit.code === 0 && result.output.length > 0;
  }

  private async readAsync(folders: RepositoryFolders, gitArguments: GitArguments, limits: ProgramLimits, signal?: AbortSignal): Promise<ProgramResult> {
    return await this.runner.runAsync(ProgramRun.readGit(gitArguments, folders.top, limits, signal));
  }

  private async writeAsync(folders: RepositoryFolders, values: readonly string[], signal: AbortSignal | undefined,
    compare: () => Promise<void>): Promise<ProgramResult> {
    return await this.runner.runAsync(
      ProgramRun.writeGit(new GitArguments(values), folders.top, folders.gitFolder, folders.commonGitFolder, StashEntryWriter.LIMITS, signal).comparing(compare));
  }

  private static failureOf(values: readonly string[], result: ProgramResult): GitFailedException {
    const text = `${result.output.toString(Resources.utf8Encoding)}${result.errors.toString(Resources.utf8Encoding)}`;
    return new GitFailedException(Resources.formatGitCommand(values), { text, source: UntrustedSource.Repository });
  }
}
