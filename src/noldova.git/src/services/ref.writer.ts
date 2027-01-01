/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { ChosenRef } from "../models/chosen-ref.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import { RefTarget } from "../models/ref-target.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RefIdReader } from "./ref-id.reader.ts";

export class RefWriter implements IGitWrite {
  public readonly comparison: WriteComparison = WriteComparison.Head;
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private readonly runner: ProgramRunner;
  private readonly gitArguments: readonly string[];
  private readonly command: string;
  private readonly taken: GitFailureException | null;
  private readonly target: ChosenRef | null;
  // The branches the command moves, makes or deletes.
  private readonly branches: readonly string[];
  private readonly refs: RefIdReader;
  public readonly method: string;
  public readonly undo: UndoMode = UndoMode.Refs;

  public constructor(runner: ProgramRunner, method: string, gitArguments: readonly string[], command: string, taken: GitFailureException | null,
    target: ChosenRef | null = null, branches: readonly string[] = []) {
    this.runner = runner;
    this.method = method;
    this.gitArguments = gitArguments;
    this.command = command;
    this.taken = taken;
    this.target = target;
    this.branches = branches;
    this.refs = new RefIdReader(runner);
  }

  public refuse(): void {}

  // It touches no file, and compares the branch or tag itself.
  public takesStaged(): readonly string[] {
    return [];
  }

  public isOwn(before: RefSnapshot, after: RefSnapshot): boolean {
    return RefSnapshot.haveMovedOnly(before, after, this.branches);
  }

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const chosen = Object.isNull(this.target) ? null : await this.refs.readAsync(folders.top, this.target.ref, signal);
    if (this.target?.isAt(chosen) === false)
      throw new StatusMovedException();
    // Git takes a tag only while it is the object it is given; it has nothing to give a branch's rename or deletion, which its commit is compared for.
    const gitArguments = new GitArguments([...this.gitArguments, ...this.target?.isGiven === true && !Object.isNull(chosen) ? [chosen.id] : []]);
    const run = ProgramRun.writeGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, RefWriter.LIMITS, signal);
    const result = await this.runner.runAsync(run.comparing(async () => {
      if (!Object.isNull(this.target) && !RefTarget.areSame(await this.refs.readAsync(folders.top, this.target.ref, signal), chosen))
        throw new StatusMovedException();
    }));
    if (result.exit.code === 0)
      return;
    const text = result.errors.toString(Resources.utf8Encoding);
    if (!Object.isNull(this.taken) && Resources.branchExistsPattern.test(text))
      throw this.taken;
    throw new GitFailedException(this.command, { text, source: UntrustedSource.Repository });
  }
}
