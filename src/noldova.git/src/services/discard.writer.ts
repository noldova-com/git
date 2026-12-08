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
import { DiscardRefusedException } from "../exceptions/discard-refused.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { PathBatches } from "../models/path-batches.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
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
  private readonly paths: readonly string[];
  private readonly checkpoints: CheckpointStore;
  private readonly names: StoredNamesReader;

  public readonly times: StepTimes;
  public checkpoint: IWriteCheckpoint | null = null;

  public constructor(runner: ProgramRunner, paths: readonly string[], checkpoints: CheckpointStore, log: StepLog) {
    this.runner = runner;
    this.paths = paths;
    this.checkpoints = checkpoints;
    this.names = new StoredNamesReader(runner);
    this.times = log.start(Resources.formatDiscardSteps(paths.length));
  }

  public get undo(): UndoMode {
    return Object.isNull(this.checkpoint) ? UndoMode.None : UndoMode.Checkpoint;
  }

  public refuse(status: GitStatus): void {
    for (const path of this.paths) {
      const entry = status.entries.find(t => t.path === path);
      if (Object.isUndefined(entry) || entry.worktree === FileState.Unmodified || !Object.isNull(entry.submodule))
        throw new DiscardRefusedException(path);
    }
  }

  public requestAsync(): Promise<IPermissionRequest | null> {
    return Promise.resolve(null);
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    if (this.checkpoints.isAvailable) {
      const present = new Set(status.entries.filter(t => t.worktree !== FileState.Deleted).map(t => t.path));
      const stored = await this.times.timeAsync(Resources.namesStep, () => this.names.readAsync(folders.top, this.paths, present, signal));
      const id = await this.times.timeAsync(Resources.captureStep,
        () => this.checkpoints.captureAsync(folders.top, Resources.formatDiscardLabel(this.paths.length), stored, CapturedChange.Discard, signal));
      this.checkpoint = Object.isNull(id) ? null : new WriteCheckpoint(id, stored);
    }
    const untracked = new Set(status.entries.filter(t => DiscardWriter.isUntracked(t)).map(t => t.path));
    await this.runStepAsync(Resources.restoreStep, DiscardWriter.RESTORE, this.paths.filter(t => !untracked.has(t)), folders, signal);
    await this.runStepAsync(Resources.cleanStep, DiscardWriter.CLEAN, this.paths.filter(t => untracked.has(t)), folders, signal);
  }

  private static isUntracked(entry: StatusEntry): boolean {
    return entry.index === FileState.Untracked;
  }

  private async runStepAsync(step: string, gitArguments: GitArguments, paths: readonly string[], folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    if (paths.length > 0)
      await this.times.timeAsync(step, () => this.runEachAsync(gitArguments, paths, folders, signal));
  }

  private async runEachAsync(gitArguments: GitArguments, paths: readonly string[], folders: RepositoryFolders, signal?: AbortSignal): Promise<void> {
    for (const batch of PathBatches.split(paths)) {
      const run = ProgramRun.writeGit(gitArguments.withPaths(batch), folders.top, folders.gitFolder, folders.commonGitFolder, DiscardWriter.LIMITS, signal);
      const result = await this.runner.runAsync(run);
      if (result.exit.code !== 0)
        throw new GitFailedException(Resources.formatGitCommand(gitArguments.options), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    }
  }
}
