/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { FileState, type GitStatus, GitStatusEntries } from "@noldova/git.protocol";

import { StatusPages } from "../../src/models/status-pages.ts";
import { StepLog } from "../../src/models/step-log.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { StatusReading } from "../fixtures/status-reading.fixture.ts";

describe("A status of tens of thousands of changes", () => {
  const count: number = 25_000;
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let runner: ProgramRunner;
  let reading: StatusReading;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
    const blob = (await template.runGitAsync(["hash-object", "-w", "--stdin"], "x\n")).trim();
    const paths = Array.from({ length: count }, (_, index) => `many/f${String(index).padStart(5, "0")}.txt`);
    await template.runGitAsync(["update-index", "--index-info"], paths.map(t => `100644 ${blob}\t${t}\n`).join(""));
    await template.runGitAsync(["commit", "--quiet", "-m", "Many"]);
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    const supervisor: DesktopFixture = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    reading = new StatusReading(runner, repository.folder);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("reads every change, then stages and unstages them all from the status with no paths sent", async () => {
    const read = await reading.readAsync();
    await read.runAsync(new StageWriter(runner, new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner), [], true));
    const staged = await reading.readAsync();
    await staged.runAsync(new UnstageWriter(runner, new HooksReader(runner, AppDatabases.none), [], true));
    const unstaged = (await reading.readAsync()).status;

    assert.deepEqual([read.status.entries.length, read.status.truncated, read.status.entries.at(-1)?.path], [count, false, "many/f24999.txt"]);
    assert.deepEqual([StatusReading.countOf(staged.status, FileState.Deleted, FileState.Unmodified), StatusReading.countOf(unstaged, FileState.Unmodified, FileState.Deleted)], [count, count]);
  });

  test("sends every change of the status in pages of whole entries that each fit the page's size, and puts them together as they were read", async () => {
    const status = (await reading.readAsync()).status;
    const pages = new StatusPages(1_000_000);
    const first = pages.firstOf(repository.folder, status, true);
    const sent: GitStatusEntries[] = [new GitStatusEntries(first.entries, first.more)];
    for (let count = first.entries.length; sent.at(-1)?.more === true; count += sent.at(-1)?.entries.length ?? 0)
      sent.push(pages.pageAt(repository.folder, status.fingerprint, count));

    assert.ok(sent.length > 2 && sent.every(t => JSON.stringify(t.toJson()).length <= 1_000_000 + 100), `${sent.length} pages`);
    assert.deepEqual(sent.flatMap(t => t.entries), status.entries);
  });

  test("stages a picked 12,000 changes, past the old limit of 10,000, and a folder's changes by the folder's path", async () => {
    const picked = Array.from({ length: 12_000 }, (_, index) => `many/f${String(index).padStart(5, "0")}.txt`);
    await (await reading.readAsync()).runAsync(new StageWriter(runner, new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner), picked));
    const some = (await reading.readAsync()).status;
    await (await reading.readAsync()).runAsync(new StageWriter(runner, new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner), ["many"]));

    assert.deepEqual([StatusReading.countOf(some, FileState.Deleted, FileState.Unmodified), StatusReading.countOf(some, FileState.Unmodified, FileState.Deleted),
      StatusReading.countOf((await reading.readAsync()).status, FileState.Deleted, FileState.Unmodified)], [12_000, count - 12_000, count]);
  });

  test("reads the lists of 25,000 changes, half of them staged, without git's line counts, and still pages that read after a newer one", async () => {
    const half = Array.from({ length: count / 2 }, (_, index) => `many/f${String(index).padStart(5, "0")}.txt`);
    await (await reading.readAsync()).runAsync(new StageWriter(runner, new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner), half));
    const runs = vi.spyOn(ProgramRunner.prototype, "runAsync");
    let lists: GitStatus;
    let ranNumstat: boolean;
    try {
      lists = await reading.readUncountedAsync();
      ranNumstat = runs.mock.calls.some(([run]) => run.arguments.includes("--numstat"));
    } finally {
      runs.mockRestore();
    }
    const pages = new StatusPages(1_000_000);
    const first = pages.firstOf(repository.folder, lists, false);
    await repository.writeAsync("new.txt", "x\n");
    pages.firstOf(repository.folder, await reading.readUncountedAsync(), false);

    assert.deepEqual([ranNumstat, StatusReading.countOf(lists, FileState.Deleted, FileState.Unmodified), StatusReading.countOf(lists, FileState.Unmodified, FileState.Deleted),
      lists.entries.every(t => t.indexCounts === null && t.worktreeCounts === null)], [false, count / 2, count / 2, true]);
    assert.deepEqual(pages.pageAt(repository.folder, lists.fingerprint, first.entries.length).entries[0], lists.entries[first.entries.length]);
  });

  test("discards a folder's changes by the folder's path, every one of them", async () => {
    await (await reading.readAsync()).runAsync(new DiscardWriter(runner, ["many"], new CheckpointStore(() => null), new StepLog(() => 0, () => undefined)));

    assert.deepEqual((await reading.readAsync()).status.entries, []);
  });
});
