/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type DiffHunk, DiffScope, DiffScopeKind, FailureCode } from "@noldova/git.protocol";

import { LinesRefusedException } from "../../src/exceptions/lines-refused.exception.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import type { CleanUps } from "./clean-ups.fixture.ts";
import { DesktopFixture } from "./desktop.fixture.ts";
import { RepositoryFixture } from "./repository.fixture.ts";
import type { RepositoryState } from "./repository-state.fixture.ts";
import { StatusReading } from "./status-reading.fixture.ts";

// A test's repository, copied from the specs' template, whose chosen lines are staged and unstaged as the runtime part does it.
// Its folders and status are read once: the folders stay the same, and the writer takes a status, as every write does, but reads the file's diff itself.
export class LinesWriting {
  private state: Promise<RepositoryState> | null = null;
  private readonly reading: StatusReading;
  public readonly repository: RepositoryFixture;
  public readonly runner: ProgramRunner;
  public readonly supervisor: DesktopFixture;

  public constructor(repository: RepositoryFixture, supervisor: DesktopFixture) {
    this.repository = repository;
    this.supervisor = supervisor;
    this.runner = new ProgramRunner(supervisor.context);
    this.reading = new StatusReading(this.runner, repository.folder);
  }

  public static async createAsync(template: RepositoryFixture, cleanUps: CleanUps): Promise<LinesWriting> {
    const repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    return new LinesWriting(repository, supervisor);
  }

  public static refused(message: string): (error: unknown) => boolean {
    return error => error instanceof LinesRefusedException && error.code === FailureCode.Refused && Object.isNull(error.gitCode)
      && Object.isNull(error.output) && error.message === message;
  }

  public stateAsync(): Promise<RepositoryState> {
    this.state ??= this.reading.readAsync();
    return this.state;
  }

  public async shownAsync(file: string, staged: boolean): Promise<readonly DiffHunk[]> {
    const scope = new DiffScope(staged ? DiffScopeKind.Staged : DiffScopeKind.Worktree);
    return (await new DiffReader(this.runner).readAsync(this.repository.folder, scope, [file])).files.flatMap(t => t.hunks);
  }

  public async writeAsync(file: string, lines: readonly number[], staged: boolean, shown?: readonly DiffHunk[]): Promise<void> {
    const hunks = shown ?? await this.shownAsync(file, staged);
    const { folders, status } = await this.stateAsync();
    await new LinesWriter(this.runner, new FilterOptionsReader(this.runner), file, lines, hunks, staged).runAsync(folders, status);
  }

  public async indexAsync(file: string = "a.txt"): Promise<string> {
    return await this.repository.runGitAsync(["show", `:${file}`]);
  }

  public async commitAsync(file: string, content: string): Promise<void> {
    await this.repository.writeAsync(file, content);
    await this.repository.runGitAsync(["add", "--", file]);
    await this.repository.runGitAsync(["commit", "--quiet", "-m", `Add ${file}`]);
  }
}
