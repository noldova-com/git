/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { Access } from "../../src/enums/access.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { OptionalFile } from "./optional-file.fixture.ts";
import type { RepositoryFixture } from "./repository.fixture.ts";

// Git's own answers to reads that depend on its settings alone, each given again while every file the settings come from holds the same bytes.
// A write reads the same settings several times, and starting git for each is most of what its tests take.
export class SettingsAnswers {
  private static readonly READS: RegExp = /^(?:config|remote get-url|version)(?: |$)/v;
  private static readonly INCLUDE: RegExp = /\[\s*include/iv;
  private readonly repository: RepositoryFixture;
  private readonly answers: Map<string, ProgramResult> = new Map();

  public constructor(repository: RepositoryFixture) {
    this.repository = repository;
  }

  public async answerAsync(run: ProgramRun, askAsync: () => Promise<ProgramResult>): Promise<ProgramResult> {
    const key = await this.keyOfAsync(run);
    const known = Object.isNull(key) ? undefined : this.answers.get(key);
    if (!Object.isUndefined(known))
      return known;
    const answer = await askAsync();
    // Settings that changed while git read them belong to neither side.
    if (!Object.isNull(key) && await this.keyOfAsync(run) === key)
      this.answers.set(key, answer);
    return answer;
  }

  // Null for a run that reads more than the settings, and for settings that name further files or can't be read.
  private async keyOfAsync(run: ProgramRun): Promise<string | null> {
    if (run.access !== Access.Read || run.workingFolder !== this.repository.folder || !SettingsAnswers.READS.test(run.arguments.join(" ")))
      return null;
    const { gitFolder, home, configuration } = this.repository;
    const files = [path.join(gitFolder, "config"), path.join(gitFolder, "config.worktree"), path.join(home, ".gitconfig"), path.join(configuration, "git", "config")];
    const reads = await Promise.allSettled(files.map(t => OptionalFile.readAsync(t, "latin1")));
    const settings = reads.flatMap(t => t.status === "fulfilled" ? [t.value] : []);
    return settings.length < files.length || Object.isNull(settings[0]) || settings.some(t => SettingsAnswers.INCLUDE.test(t ?? "")) ? null : JSON.stringify([run.arguments, run.variables, settings]);
  }
}
