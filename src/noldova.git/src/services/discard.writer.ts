/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { FileState, GitNames, type GitStatus, type StatusEntry, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CapturedChange } from "../enums/captured-change.ts";
import { DiscardNameException } from "../exceptions/discard-name.exception.ts";
import { DiscardRefusedException } from "../exceptions/discard-refused.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { GitArguments } from "../models/git-arguments.ts";
import type { GitPath } from "../models/git-path.ts";
import { PathBatches } from "../models/path-batches.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import type { StepLog } from "../models/step-log.ts";
import type { StepTimes } from "../models/step-times.ts";
import { WriteCheckpoint } from "../models/write-checkpoint.ts";
import { Resources } from "../resources.ts";
import type { CheckpointStore } from "./checkpoint-store.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { StoredNamesReader } from "./stored-names.reader.ts";

export class DiscardWriter implements IGitWrite {
  public readonly method: string = GitNames.discardMethod;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly RESTORE: GitArguments = new GitArguments(Resources.restoreWorktreeArguments);
  private static readonly CLEAN: GitArguments = new GitArguments(Resources.cleanArguments);
  private readonly runner: ProgramRunner;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;
  private readonly checkpoints: CheckpointStore;
  private readonly names: StoredNamesReader;
  private count: number | null;

  public readonly times: StepTimes;
  public checkpoint: IWriteCheckpoint | null = null;

  public constructor(runner: ProgramRunner, paths: readonly (string | GitPath)[], checkpoints: CheckpointStore, log: StepLog, all: boolean = false) {
    this.runner = runner;
    this.paths = paths;
    this.all = all;
    this.checkpoints = checkpoints;
    this.names = new StoredNamesReader(runner);
    this.count = all ? null : paths.length;
    this.times = log.start(() => Resources.formatDiscardSteps(this.count));
  }

  public get undo(): UndoMode {
    return Object.isNull(this.checkpoint) ? UndoMode.None : UndoMode.Checkpoint;
  }

  public refuse(status: GitStatus): void {
    const entries = new Map(status.entries.map(t => [t.path, t]));
    const paths = this.pathsOf(status);
    this.count = paths.length;
    for (const path of paths) {
      const entry = entries.get(path);
      if (Object.isUndefined(entry) || entry.worktree === FileState.Unmodified || !Object.isNull(entry.submodule))
        throw new DiscardRefusedException(path);
    }
  }

  public requestAsync(): Promise<IPermissionRequest | null> {
    return Promise.resolve(null);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const paths = this.pathsOf(status);
    if (this.checkpoints.isAvailable) {
      const present = new Set(status.entries.filter(t => t.worktree !== FileState.Deleted).map(t => t.path));
      const stored = await this.times.timeAsync(Resources.namesStep, () => this.names.readAsync(folders.top, paths, present, signal));
      const id = await this.times.timeAsync(Resources.captureStep,
        () => this.checkpoints.captureAsync(folders.top, Resources.formatDiscardLabel(paths.length), stored, CapturedChange.Discard, signal));
      this.checkpoint = Object.isNull(id) ? null : new WriteCheckpoint(id, stored);
    }
    const untracked = new Set(status.entries.filter(t => DiscardWriter.isUntracked(t)).map(t => t.path));
    await this.restoreAsync(paths.filter(t => !untracked.has(t)), folders, signal);
    await this.cleanAsync(paths.filter(t => untracked.has(t)), folders, signal);
  }

  // A checkpoint keeps files by their paths' texts, so it can't hold one whose path isn't UTF-8, and the text may be another file's path.
  private pathsOf(status: GitStatus): readonly string[] {
    return StatusPaths.resolve(status, this.paths, this.all, StatusPaths.isDiscardable).map(t => {
      if (!Object.isUndefined(t.bytes))
        throw new DiscardNameException(t.text);
      return t.text;
    });
  }

  private static isUntracked(entry: StatusEntry): boolean {
    return entry.index === FileState.Untracked;
  }

  private async restoreAsync(paths: readonly string[], folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    if (paths.length > 0)
      await this.times.timeAsync(Resources.restoreStep, () => this.checkAsync(DiscardWriter.RESTORE,
        ProgramRun.writeGitPaths(DiscardWriter.RESTORE, paths, folders.top, folders.gitFolder, folders.commonGitFolder, DiscardWriter.LIMITS, signal)));
  }

  private async cleanAsync(paths: readonly string[], folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    if (paths.length > 0)
      await this.times.timeAsync(Resources.cleanStep, async () => {
        for (const batch of PathBatches.split(paths))
          await this.checkAsync(DiscardWriter.CLEAN, ProgramRun.writeGit(DiscardWriter.CLEAN.withPaths(batch), folders.top, folders.gitFolder, folders.commonGitFolder,
            DiscardWriter.LIMITS, signal));
      });
  }

  private async checkAsync(gitArguments: GitArguments, run: ProgramRun): Promise<void> {
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(gitArguments.options), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }
}
