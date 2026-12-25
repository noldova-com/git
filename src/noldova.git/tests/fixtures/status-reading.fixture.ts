/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FileState, GitStatus } from "@noldova/git.protocol";

import { AppDatabases } from "../../src/services/app-databases.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import type { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { RepositoryState } from "./repository-state.fixture.ts";

export class StatusReading {
  private readonly repositories: RepositoryReader;
  private readonly statuses: StatusReader;
  private readonly folder: string;

  public constructor(runner: ProgramRunner, folder: string) {
    this.repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    this.statuses = new StatusReader(runner, AppDatabases.none);
    this.folder = folder;
  }

  public static countOf(status: GitStatus, index: FileState, worktree: FileState): number {
    return status.entries.filter(t => t.index === index && t.worktree === worktree).length;
  }

  public async readAsync(): Promise<RepositoryState> {
    const folders = await this.repositories.readAsync(this.folder);

    return new RepositoryState(folders, await this.statuses.readAsync(folders));
  }

  public async readUncountedAsync(): Promise<GitStatus> {
    return this.statuses.readUncountedAsync(await this.repositories.readAsync(this.folder));
  }
}
