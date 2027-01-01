/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { isDeepStrictEqual } from "node:util";

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { FileState, GitNames, type GitStatus, type StatusEntry, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { NoRoomException } from "../exceptions/no-room.exception.ts";
import { NothingToStashException } from "../exceptions/nothing-to-stash.exception.ts";
import { StashUnlistedException } from "../exceptions/stash-unlisted.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { WriteCheckpoint } from "../models/write-checkpoint.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RefIdReader } from "./ref-id.reader.ts";
import { WorktreeRoom } from "./worktree-room.ts";

export class StashWriter implements IGitWrite {
  public readonly method: string = GitNames.stashMethod;
  public checkpoint: IWriteCheckpoint | null = null;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.longWriteMilliseconds);
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.gitReadMilliseconds);
  private static readonly IDS: GitArguments = new GitArguments(Resources.stashIdsArguments);
  private static readonly LEFT_OUT: ReadonlySet<FileState> = new Set([FileState.Untracked, FileState.Ignored]);
  private static readonly ADDED: ReadonlySet<FileState> = new Set([FileState.Added, FileState.Renamed, FileState.Copied]);
  private readonly runner: ProgramRunner;
  private readonly message: string | null;
  private readonly includeUntracked: boolean;
  private readonly refs: RefIdReader;

  public constructor(runner: ProgramRunner, message: string | null, includeUntracked: boolean) {
    this.runner = runner;
    this.message = message;
    this.includeUntracked = includeUntracked;
    this.refs = new RefIdReader(runner);
  }

  public get undo(): UndoMode {
    return Object.isNull(this.checkpoint) ? UndoMode.None : UndoMode.Stash;
  }

  public refuse(status: GitStatus): void {
    if (status.truncated)
      throw new StashUnlistedException();
    if (!status.entries.some(t => this.takes(t)))
      throw new NothingToStashException();
  }

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  // Git saves the stash before it puts the files back as HEAD has them, so where one has no room it would stop half-way, with the stash made and the changes still there.
  // It stashes whatever has changed by then, so the folder is looked at right before it starts, after the status was compared.
  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    let before: readonly string[] = [];
    const values: string[] = [...Resources.stashPushArguments];
    if (this.includeUntracked)
      values.push(Resources.includeUntrackedOption);
    if (!Object.isNull(this.message))
      values.push(Resources.stashMessageOption, this.message);
    values.push(...Resources.stashWholeFolder);
    await this.gitAsync(ProgramRun.writeGit(new GitArguments(values), folders.top, folders.gitFolder, folders.commonGitFolder, StashWriter.LIMITS, signal)
      .comparing(async () => {
        before = await this.listAsync(folders, signal);
        await this.requireRoomAsync(folders.top, status);
      }));
    const [id, ...rest] = await this.listAsync(folders, signal);
    if (Object.isUndefined(id) || isDeepStrictEqual([id, ...rest], before))
      throw new NothingToStashException();
    // Git doesn't say which stash it made, so it is known only as the one that came on top of the same list, from the same commit. Otherwise another program stashed
    // meanwhile, and there is no telling which one an undo would take.
    const base = await this.readAsync(folders, new GitArguments(Resources.formatStashBaseArguments(id)), signal);
    if (isDeepStrictEqual(rest, before) && base.exit.code === 0 && base.output.toString(Resources.utf8Encoding).trim() === status.head)
      this.checkpoint = new WriteCheckpoint(id, []);
  }

  // The stashes by their commits, newest first.
  private async listAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<readonly string[]> {
    if (Object.isNull(await this.refs.readAsync(folders.top, Resources.stashRef, signal)))
      return [];
    const listed = await this.readAsync(folders, StashWriter.IDS, signal);
    if (listed.exit.code !== 0 || listed.isTruncated)
      throw new GitFailedException(Resources.stashCommand, { text: listed.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return listed.output.toString(Resources.utf8Encoding).split(Resources.lineEnd).filter(t => t.length > 0);
  }

  // The stash takes out the files HEAD doesn't have, and the untracked ones when they are included. It puts back every other changed file and a rename's old one; where
  // the index lost one of them, a file that stands there is none the stash takes, unless it leaves too.
  private async requireRoomAsync(top: string, status: GitStatus): Promise<void> {
    const leaving: GitPath[] = [];
    const back: GitPath[] = [];
    const absent = new Set<GitPath>();
    for (const entry of status.entries) {
      const file = StatusPaths.pathOf(entry);
      if (StashWriter.ADDED.has(entry.index) || (this.includeUntracked && entry.index === FileState.Untracked))
        leaving.push(file);
      else if (entry.index !== FileState.Untracked && Object.isNull(entry.submodule))
        back.push(file);
      if (entry.index === FileState.Deleted)
        absent.add(file);
      if (entry.index === FileState.Renamed && !Object.isNull(entry.originalPath)) {
        const original = new GitPath(entry.originalPath, entry.originalPathBytes);
        back.push(original);
        absent.add(original);
      }
    }
    for (const [file, blocker] of await new WorktreeRoom(top, leaving).blockedAsync(back, absent))
      throw new NoRoomException(file.text, blocker);
  }

  private takes(entry: StatusEntry): boolean {
    if (entry.index === FileState.Unmodified && !Object.isNull(entry.submodule) && !entry.submodule.commitChanged)
      return false;
    return !StashWriter.LEFT_OUT.has(entry.index) || (this.includeUntracked && entry.index === FileState.Untracked);
  }

  private async readAsync(folders: RepositoryFolders, gitArguments: GitArguments, signal?: AbortSignal): Promise<ProgramResult> {
    return await this.runner.runAsync(ProgramRun.readGit(gitArguments, folders.top, StashWriter.READ_LIMITS, signal));
  }

  private async gitAsync(run: ProgramRun): Promise<void> {
    const result = await this.runner.runAsync(run);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.stashCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }
}
