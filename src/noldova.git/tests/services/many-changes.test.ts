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

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FileState, type GitStatus } from "@noldova/git.protocol";

import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryState } from "../fixtures/repository-state.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("A status of tens of thousands of changes", () => {
  const count: number = 25_000;
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    const supervisor: DesktopFixture = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    statuses = new StatusReader(runner);
    await mkdir(path.join(repository.folder, "many"));
    for (let start = 0; start < count; start += 1000)
      await Promise.all(Array.from({ length: Math.min(1000, count - start) }, (_, index) =>
        writeFile(path.join(repository.folder, "many", `f${String(start + index).padStart(5, "0")}.txt`), `${start + index}\n`)));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readAsync = async (): Promise<RepositoryState> => {
    const folders = await repositories.readAsync(repository.folder);
    return new RepositoryState(folders, await statuses.readAsync(folders));
  };
  const countOf = (status: GitStatus, index: FileState): number => status.entries.filter(t => t.index === index).length;

  test("reads every change, then stages and unstages them all from the status with no paths sent", async () => {
    const read = await readAsync();
    await read.runAsync(new StageWriter(runner, new HooksReader(runner), new FilterOptionsReader(runner), [], true));
    const staged = await readAsync();
    await staged.runAsync(new UnstageWriter(runner, new HooksReader(runner), [], true));
    const unstaged = (await readAsync()).status;

    assert.deepEqual([read.status.entries.length, read.status.truncated, read.status.entries.at(-1)?.path], [count, false, "many/f24999.txt"]);
    assert.deepEqual([countOf(staged.status, FileState.Added), countOf(unstaged, FileState.Untracked)], [count, count]);
  });

  test("stages a picked 12,000 changes, past the old limit of 10,000, and a folder's changes by the folder's path", async () => {
    const picked = Array.from({ length: 12_000 }, (_, index) => `many/f${String(index).padStart(5, "0")}.txt`);
    await (await readAsync()).runAsync(new StageWriter(runner, new HooksReader(runner), new FilterOptionsReader(runner), picked));
    const some = (await readAsync()).status;
    await (await readAsync()).runAsync(new StageWriter(runner, new HooksReader(runner), new FilterOptionsReader(runner), ["many"]));

    assert.deepEqual([countOf(some, FileState.Added), countOf(some, FileState.Untracked), countOf((await readAsync()).status, FileState.Added)], [12_000, count - 12_000, count]);
  });

  test("discards a folder's changes by the folder's path, every one of them", async () => {
    await (await readAsync()).runAsync(new DiscardWriter(runner, ["many"], new CheckpointStore(() => null)));

    assert.deepEqual((await readAsync()).status.entries, []);
  });
});
