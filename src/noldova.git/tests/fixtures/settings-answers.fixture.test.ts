/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { ProcessExit } from "@noldova/desktop.runtime";
import { afterEach, beforeEach, describe, test } from "vitest";

import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { CleanUps } from "./clean-ups.fixture.ts";
import { RepositoryFixture } from "./repository.fixture.ts";
import { SettingsAnswers } from "./settings-answers.fixture.ts";

describe("SettingsAnswers", () => {
  const cleanUps: CleanUps = new CleanUps();
  let repository: RepositoryFixture;
  let answers: SettingsAnswers;
  let asked: number;
  const limits = new ProgramLimits(1_000, 1_000);

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    answers = new SettingsAnswers(repository);
    asked = 0;
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readOf = (...gitArguments: string[]): ProgramRun => ProgramRun.readGit(new GitArguments(gitArguments), repository.folder, limits);
  const setAsync = async (name: string, value: string): Promise<unknown> => await repository.runGitAsync(["config", name, value]);
  // How many times git is asked for the run, given twice.
  const askedTwiceAsync = async (run: ProgramRun, onAsked: () => Promise<unknown> = () => Promise.resolve()): Promise<number> => {
    const before = asked;
    for (let time = 0; time < 2; time++)
      await answers.answerAsync(run, async () => {
        asked++;
        await onAsked();
        return new ProgramResult(new ProcessExit(0, null), Buffer.from(String(asked)), Buffer.alloc(0), false);
      });
    return asked - before;
  };

  test("asks git once for a read of the settings, and again once any of its files, its arguments or its variables are others", async () => {
    const run = readOf("config", "--get", "user.name");

    const counts = [await askedTwiceAsync(run), await askedTwiceAsync(readOf("config", "--get", "user.email")), await askedTwiceAsync(run.withVariables({ GIT_CONFIG_COUNT: "0" }))];
    await setAsync("user.name", "Another");
    counts.push(await askedTwiceAsync(run));
    await writeFile(path.join(repository.home, ".gitconfig"), "[user]\n\tname = Third\n");
    counts.push(await askedTwiceAsync(run), await askedTwiceAsync(run));

    assert.deepEqual(counts, [1, 1, 1, 1, 1, 0]);
  });

  test("asks git each time for what the settings alone don't answer", async () => {
    const other = ProgramRun.readGit(new GitArguments(["config", "--get", "user.name"]), repository.root, limits);
    const write = ProgramRun.writeGit(new GitArguments(["config", "--", "user.name", "Another"]), repository.folder, repository.gitFolder, repository.gitFolder, limits);
    const counts: number[] = [];
    for (const run of [readOf("status"), readOf("remote", "show", "origin"), other, write])
      counts.push(await askedTwiceAsync(run));
    await setAsync("include.path", "more");
    counts.push(await askedTwiceAsync(readOf("config", "--get", "user.name")));

    assert.deepEqual(counts, [2, 2, 2, 2, 2]);
  });

  test("asks git each time once a settings file that wasn't there is there and can't be read", async () => {
    const run = readOf("config", "--get", "user.name");
    const counts = [await askedTwiceAsync(run)];

    await mkdir(path.join(repository.gitFolder, "config.worktree"));
    counts.push(await askedTwiceAsync(run));

    assert.deepEqual(counts, [1, 2]);
  });

  test("keeps no answer that git gave while the settings changed", async () => {
    let value = 0;

    assert.equal(await askedTwiceAsync(readOf("config", "--get", "user.name"), () => setAsync("user.name", `Name ${++value}`)), 2);
  });
});
