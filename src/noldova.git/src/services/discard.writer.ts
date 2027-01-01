/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { FileState, GitNames, type GitStatus, type StatusEntry, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CapturedChange } from "../enums/captured-change.ts";
import { WriteComparison } from "../enums/write-comparison.ts";
import { DiscardChangedException } from "../exceptions/discard-changed.exception.ts";
import { DiscardNameException } from "../exceptions/discard-name.exception.ts";
import { DiscardRefusedException } from "../exceptions/discard-refused.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { NoRoomException } from "../exceptions/no-room.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { LimitedMap } from "../models/limited-map.ts";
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
import { FilePresence } from "./file-presence.ts";
import { IndexVersionsReader } from "./index-versions.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { StatusMarks } from "./status-marks.ts";
import { StoredNamesReader } from "./stored-names.reader.ts";
import { WorktreeRoom } from "./worktree-room.ts";

export class DiscardWriter implements IGitWrite {
  public readonly method: string = GitNames.discardMethod;
  public readonly comparison: WriteComparison = WriteComparison.Repository;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private static readonly RESTORE: GitArguments = new GitArguments(Resources.restoreWorktreeArguments);
  private static readonly CLEAN: GitArguments = new GitArguments(Resources.cleanArguments);
  private readonly runner: ProgramRunner;
  private readonly paths: readonly (string | GitPath)[];
  private readonly all: boolean;
  private readonly checkpoints: CheckpointStore;
  private readonly names: StoredNamesReader;
  private readonly versions: IndexVersionsReader;
  private readonly done: Set<string> = new Set();
  private asked: readonly string[] = [];
  private stored: readonly string[] = [];
  private captured: string | null = null;
  private count: number | null;

  public readonly times: StepTimes;

  public constructor(runner: ProgramRunner, paths: readonly (string | GitPath)[], checkpoints: CheckpointStore, log: StepLog, all: boolean = false) {
    this.runner = runner;
    this.paths = paths;
    this.all = all;
    this.checkpoints = checkpoints;
    this.names = new StoredNamesReader(runner);
    this.versions = new IndexVersionsReader(runner);
    this.count = all ? null : paths.length;
    this.times = log.start(() => Resources.formatDiscardSteps(this.count));
  }

  public get undo(): UndoMode {
    return Object.isNull(this.checkpoint) ? UndoMode.None : UndoMode.Checkpoint;
  }

  // The checkpoint with the paths this discard changed, so its undo never puts back one it left as it was.
  public get checkpoint(): IWriteCheckpoint | null {
    const id = this.captured;
    const isDone = this.asked.map(t => this.done.has(t));
    return Object.isNull(id) ? null : new WriteCheckpoint(id, this.stored.filter((_, index) => isDone[index]));
  }

  public get hasWritten(): boolean {
    return this.done.size > 0;
  }

  public refuse(status: GitStatus): void {
    const entries = new Map(status.entries.map(t => [t.path, t]));
    const paths = this.pathsOf(status);
    this.count = paths.length;
    for (const file of paths) {
      const entry = entries.get(file);
      if (Object.isUndefined(entry) || entry.worktree === FileState.Unmodified || !Object.isNull(entry.submodule))
        throw new DiscardRefusedException(file);
    }
  }

  public requestAsync(): Promise<IPermissionRequest | null> {
    return Promise.resolve(null);
  }

  // The new files go first, since one may be in the place of a file to put back. Each path is compared last before the run of git that changes it starts.
  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const paths = this.pathsOf(status);
    const untracked = new Set(status.entries.filter(t => DiscardWriter.isUntracked(t)).map(t => t.path));
    const added = paths.filter(t => untracked.has(t));
    const tracked = paths.filter(t => !untracked.has(t));
    for (const [file, blocker] of await new WorktreeRoom(folders.top, DiscardWriter.named(added)).blockedAsync(DiscardWriter.named(tracked)))
      throw new NoRoomException(file.text, blocker);
    if (this.checkpoints.isAvailable) {
      const present = new Set(status.entries.filter(t => t.worktree !== FileState.Deleted).map(t => t.path));
      this.asked = paths;
      this.stored = await this.times.timeAsync(Resources.namesStep, () => this.names.readAsync(folders.top, paths, present, signal));
      this.captured = await this.times.timeAsync(Resources.captureStep,
        () => this.checkpoints.captureAsync(folders.top, Resources.formatDiscardLabel(paths.length), this.stored, CapturedChange.Discard, signal));
    }
    const marks = StatusMarks.of(status);
    const gone = new Set(status.entries.filter(t => t.worktree === FileState.Deleted).map(t => t.path));
    const left = [...await this.cleanAsync(added, marks, folders, signal), ...await this.restoreAsync(tracked, gone, marks, folders, signal)];
    if (left.length > 0)
      throw new DiscardChangedException(left, this.done.size);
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

  private static named(paths: readonly string[]): readonly GitPath[] {
    return paths.map(t => new GitPath(t, undefined));
  }

  private async cleanAsync(paths: readonly string[], marks: StatusMarks, folders: RepositoryFolders, signal?: AbortSignal): Promise<readonly string[]> {
    return await this.runStepAsync(Resources.cleanStep, PathBatches.split(paths), t => DiscardWriter.matchingAsync(t, file => marks.hasChangedAsync(folders.top, file)),
      async (batch, compare) => {
        const kept: Set<string> = new Set(batch);
        let isStarting = false;
        try {
          await this.checkAsync(DiscardWriter.CLEAN, ProgramRun.writeGit(DiscardWriter.CLEAN.withPaths(batch), folders.top, folders.gitFolder, folders.commonGitFolder,
            DiscardWriter.LIMITS, signal).comparing(async () => {
            await compare();
            isStarting = true;
          }));
        } finally {
          // A file that is gone though git never started was removed by someone else.
          const gone = isStarting ? await DiscardWriter.matchingAsync(batch, async t => Object.isNull(await FilePresence.entryAsync(path.join(folders.top, t)))) : [];
          for (const file of gone) {
            this.done.add(file);
            kept.delete(file);
          }
        }
        // Git says nothing of a file it passes over because it was staged or ignored since. It always passes over a repository inside this one, listed as a folder.
        return [...kept].filter(t => !t.endsWith(Resources.posixSeparator));
      });
  }

  private async restoreAsync(paths: readonly string[], gone: ReadonlySet<string>, marks: StatusMarks, folders: RepositoryFolders,
    signal?: AbortSignal): Promise<readonly string[]> {
    const batches = Array.from({ length: Math.ceil(paths.length / Resources.restoreBatchPaths) },
      (_, i) => paths.slice(i * Resources.restoreBatchPaths, (i + 1) * Resources.restoreBatchPaths));
    return await this.runStepAsync(Resources.restoreStep, batches, async batch => {
      const versions = await this.versions.readAsync(folders.top, batch, signal);
      const blocked = await new WorktreeRoom(folders.top, []).blockedAsync(DiscardWriter.named(batch));
      const changed = await DiscardWriter.matchingAsync(batch, async file => marks.hasOtherVersion(file, versions.get(file))
        || await (gone.has(file) ? StatusMarks.hasComeBackAsync(folders.top, file) : marks.hasChangedAsync(folders.top, file)));
      return new Set([...[...blocked.keys()].map(t => t.text), ...changed]);
    }, async (batch, compare) => {
      await this.checkAsync(DiscardWriter.RESTORE,
        ProgramRun.writeGitPaths(DiscardWriter.RESTORE, batch, folders.top, folders.gitFolder, folders.commonGitFolder, DiscardWriter.LIMITS, signal).comparing(compare));
      for (const file of batch)
        this.done.add(file);
      return [];
    });
  }

  // Runs git for each batch and returns the paths it left. A batch with paths that changed since the status doesn't start, and runs again without them.
  private async runStepAsync(step: string, batches: readonly (readonly string[])[], changedAsync: (batch: readonly string[]) => Promise<ReadonlySet<string>>,
    runAsync: (batch: readonly string[], compare: () => Promise<void>) => Promise<readonly string[]>): Promise<readonly string[]> {
    if (batches.length === 0)
      return [];
    return await this.times.timeAsync(step, async () => {
      const left: string[] = [];
      const waiting = batches.map(t => [...t]);
      for (let batch = waiting.shift(); !Object.isUndefined(batch); batch = waiting.shift()) {
        const paths = batch;
        let changed: ReadonlySet<string> = new Set();
        try {
          left.push(...await runAsync(paths, async () => {
            changed = await changedAsync(paths);
            if (changed.size > 0)
              throw new DiscardChangedException([...changed], this.done.size);
          }));
        } catch (error) {
          if (!(error instanceof DiscardChangedException))
            throw error;
          left.push(...changed);
          const unchanged = paths.filter(t => !changed.has(t));
          if (unchanged.length > 0)
            waiting.unshift(unchanged);
        }
      }
      return left;
    });
  }

  private static async matchingAsync(paths: readonly string[], matchesAsync: (file: string) => Promise<boolean>): Promise<ReadonlySet<string>> {
    const matching = await LimitedMap.mapAsync(paths, Resources.filesReadAtOnce, async t => await matchesAsync(t) ? [t] : []);
    return new Set(matching.flat());
  }

  private async checkAsync(gitArguments: GitArguments, run: ProgramRun): Promise<void> {
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.formatGitCommand(gitArguments.options), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }
}
