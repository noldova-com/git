/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import "@noldova/context.core";

import { RunYieldedException } from "../../src/exceptions/run-yielded.exception.ts";
import { IndexCopy } from "../../src/models/index-copy.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { IndexRefresher } from "../../src/services/index-refresher.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

const OLD: number = 1_000_000_000;

describe("IndexRefresher", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let refresher: IndexRefresher;
  let copies: string;
  const cleanUps: CleanUps = new CleanUps();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    refresher = new IndexRefresher(runner, supervisor.context);
    copies = path.join(await supervisor.context.getWorkFolderAsync(), "index-copies");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.mocked(rm).mockReset();
    await cleanUps.runAsync();
  });

  const folders = (): RepositoryFolders => new RepositoryFolders(repository.folder, repository.gitFolder, repository.gitFolder);
  const inGit = (name: string): string => path.join(repository.gitFolder, name);
  const touchAsync = async (file: string = "a.txt", seconds: number = OLD): Promise<void> => await utimes(path.join(repository.folder, file), seconds, seconds);
  const refreshAsync = async (signal: AbortSignal = new AbortController().signal): Promise<boolean> => await refresher.refreshAsync(folders(), signal);
  const copiesAsync = async (): Promise<readonly string[]> => await readdir(copies).catch(() => []);
  // Every file of the repository's git folder with its bytes and times, submodules' too. Any read of git marks a split index's shared part as used by its time.
  const gitFilesAsync = async (): Promise<ReadonlyMap<string, readonly [string, number | null]>> => {
    const files = new Map<string, readonly [string, number | null]>();
    for (const entry of await readdir(repository.gitFolder, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) {
        const file = path.join(entry.parentPath, entry.name);
        const { mtimeMs } = await stat(file);
        files.set(file, [(await readFile(file)).toString("base64"), entry.name.startsWith("sharedindex.") ? null : mtimeMs]);
      }
    return files;
  };
  // The files of the git folder that the runs with a copy changed, each run looked at by itself.
  const changesByCopies = (): readonly string[] => {
    const changes: string[] = [];
    const original = runner.runAsync.bind(runner);
    vi.spyOn(runner, "runAsync").mockImplementation(async run => {
      if (Object.isNull(run.indexFile))
        return await original(run);
      const before = await gitFilesAsync();
      const result = await original(run);
      const after = await gitFilesAsync();
      changes.push(...[...new Set([...before.keys(), ...after.keys()])].filter(t => JSON.stringify(before.get(t)) !== JSON.stringify(after.get(t))));
      return result;
    });
    return changes;
  };
  // The files whose times an index doesn't know, which diff-files names without reading them.
  const unknownAsync = async (): Promise<string> => {
    const [copy = ""] = await copiesAsync();
    return (await repository.runGitAsync(["--no-optional-locks", "diff-files", "--name-only"], "", { GIT_INDEX_FILE: path.join(copies, copy) })).trim();
  };
  const runsOf = (): readonly ProgramRun[] => {
    const runs: ProgramRun[] = [];
    const original = runner.runAsync.bind(runner);
    vi.spyOn(runner, "runAsync").mockImplementation(async run => {
      runs.push(run);
      return await original(run);
    });
    return runs;
  };

  test("refreshes a private copy, which the status and its line counts read, and leaves the repository's git folder as it was", async () => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.writeAsync("b.txt", "b\nc\n");
    await touchAsync();
    const before = await gitFilesAsync();
    const isRefreshed = await refreshAsync();
    const unknown = await unknownAsync();
    const runs = runsOf();
    const { entries } = await new StatusReader(runner, AppDatabases.none).readAsync(folders());
    const [copy = ""] = await copiesAsync();

    assert.deepEqual([isRefreshed, unknown, (await copiesAsync()).length], [true, "b.txt", 1]);
    assert.deepEqual(entries.map(t => [t.path, t.indexCounts?.toJson(), t.worktreeCounts?.toJson()]), [["b.txt", { added: 1, removed: 0 }, { added: 1, removed: 0 }]]);
    assert.deepEqual(runs.filter(t => !Object.isNull(t.indexFile)).map(t => [t.arguments.find(u => u === "status" || u === "diff"), t.indexFile]),
      [["status", path.join(copies, copy)], ["diff", path.join(copies, copy)], ["diff", path.join(copies, copy)]]);
    assert.deepEqual(await gitFilesAsync(), before);
  });

  test.each<[string, () => Promise<unknown>]>([
    ["is split", () => repository.runGitAsync(["update-index", "--split-index"])],
    ["is split by a setting", () => repository.runGitAsync(["config", "core.splitIndex", "true"])],
    ["has the untracked cache", () => repository.runGitAsync(["update-index", "--force-untracked-cache"])],
    ["is sparse", async () => {
      for (const folder of ["in", "out"]) {
        await mkdir(path.join(repository.folder, folder));
        await repository.writeAsync(`${folder}/c.txt`, "c\n");
      }
      await repository.runGitAsync(["add", "in", "out"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Folders"]);
      await repository.runGitAsync(["sparse-checkout", "set", "--cone", "--sparse-index", "in"]);
    }],
    ["holds a conflict", async () => {
      await repository.writeAsync("c.txt", "base\n");
      await repository.runGitAsync(["add", "c.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Base"]);
      await repository.runGitAsync(["switch", "--quiet", "-c", "other"]);
      await repository.writeAsync("c.txt", "other\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Other"]);
      await repository.runGitAsync(["switch", "--quiet", "main"]);
      await repository.writeAsync("c.txt", "main\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
      await assert.rejects(repository.runGitAsync(["merge", "other"]));
    }],
    ["holds a submodule", async () => {
      await repository.runGitAsync(["-c", "protocol.file.allow=always", "submodule", "--quiet", "add", template.folder.replaceAll("\\", "/"), "sub"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Submodule"]);
      await touchAsync("sub/a.txt");
    }]
  ])("answers the same status, and leaves the git folder as it was, for an index that %s", async (_, prepareAsync) => {
    await prepareAsync();
    await repository.writeAsync("new.txt", "new\n");
    await touchAsync();
    const statuses = new StatusReader(runner, AppDatabases.none);
    const plain = await statuses.readAsync(folders());
    // The search for submodules reads the index itself, and git marks the trees of a sparse one as used by their times, so those count only for the runs with a copy.
    const withoutObjectTimes = (files: ReadonlyMap<string, readonly [string, number | null]>): readonly unknown[] =>
      [...files].map(([file, [bytes, time]]) => [file, bytes, file.startsWith(inGit("objects")) ? null : time]);
    const before = await gitFilesAsync();
    const changes = changesByCopies();
    const isRefreshed = await refreshAsync();
    const unknown = await unknownAsync();
    const status = await statuses.readAsync(folders());

    assert.deepEqual([isRefreshed, unknown.includes("a.txt"), status.toJson(), changes], [true, false, plain.toJson(), []]);
    assert.deepEqual(withoutObjectTimes(await gitFilesAsync()), withoutObjectTimes(before));
  });

  test("runs no hook, neither the hooks folder's nor the configuration's", async () => {
    await mkdir(inGit("hooks"), { recursive: true });
    await writeFile(inGit("hooks/post-index-change"), "#!/bin/sh\necho ran > folder-hook-ran\n");
    await chmod(inGit("hooks/post-index-change"), 0o755);
    await repository.runGitAsync(["config", "hook.own.event", "post-index-change"]);
    await repository.runGitAsync(["config", "hook.own.command", "echo ran > own-hook-ran"]);
    await touchAsync();

    assert.deepEqual([await refreshAsync(), (await readdir(repository.folder)).filter(t => t.endsWith("ran"))], [true, []]);
  });

  // A clean filter of the repository's configuration that leaves a file in the git folder, for two files git has to read: one changed at the same size, one with another time.
  const filterAsync = async (): Promise<() => Promise<boolean>> => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.writeAsync("b.txt", "c\n");
    await Promise.all([touchAsync(), touchAsync("b.txt")]);
    await repository.runGitAsync(["config", "filter.own.clean", "echo ran > .git/filter-ran; cat"]);
    await mkdir(inGit("info"), { recursive: true });
    await writeFile(inGit("info/attributes"), "*.txt filter=own\n");
    return async () => (await readdir(repository.gitFolder)).includes("filter-ran");
  };

  test("refreshes with the repository's own filters off", async () => {
    const hasRunAsync = await filterAsync();

    assert.deepEqual([await refreshAsync(), await hasRunAsync()], [true, false]);
  });

  test("reads the status and its line counts from the copy with the repository's own filters off", async () => {
    const hasRunAsync = await filterAsync();
    await refreshAsync();
    const runs = runsOf();
    const { entries } = await new StatusReader(runner, AppDatabases.none).readAsync(folders());

    assert.deepEqual(entries.map(t => [t.path, t.worktreeCounts?.toJson()]), [["b.txt", { added: 1, removed: 1 }]]);
    assert.deepEqual([runs.filter(t => !Object.isNull(t.indexFile)).map(t => t.arguments.find(u => u === "status" || u === "diff")), await hasRunAsync()],
      [["status", "diff", "diff", "diff", "diff"], false]);
  });

  test("still shows a file that changed to the same size in the moment its index was written", async () => {
    const moment = 1_500_000_000.5;
    // Only the size and the time to the second tell a file apart, as on a disk that keeps no more.
    await repository.runGitAsync(["config", "core.checkStat", "minimal"]);
    await repository.runGitAsync(["config", "core.trustctime", "false"]);
    await repository.writeAsync("b.txt", "one\n");
    await touchAsync("b.txt", moment);
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
    await touchAsync();
    await repository.writeAsync("b.txt", "two\n");
    await touchAsync("b.txt", moment);
    await utimes(inGit("index"), moment, moment);
    const isRefreshed = await refreshAsync();
    const { entries } = await new StatusReader(runner, AppDatabases.none).readAsync(folders());

    assert.deepEqual([isRefreshed, entries.map(t => t.path)], [true, ["b.txt"]]);
  });

  test("starts from the copy it has while the index is the same, and puts the new one in its place", async () => {
    await touchAsync();
    await refreshAsync();
    const [first = ""] = await copiesAsync();
    await touchAsync("a.txt", OLD + 10);
    vi.mocked(readFile).mockClear();
    const isRefreshed = await refreshAsync();
    const read = vi.mocked(readFile).mock.calls.map(([file]) => String(file)).filter(t => t === path.join(copies, first) || t === inGit("index"));
    const names = await copiesAsync();

    assert.deepEqual([isRefreshed, read, names.length, names.includes(first), await unknownAsync()], [true, [path.join(copies, first)], 1, false, ""]);
  });

  test("keeps no copy of an index that changes while it is copied, that isn't there, or whose hooks can't be switched off", async () => {
    const find = vi.spyOn(runner.indexCopies, "findAsync").mockImplementationOnce(async () => {
      await repository.writeAsync("b.txt", "b\n");
      await repository.runGitAsync(["add", "b.txt"]);
      return null;
    });
    const answers = [await refreshAsync()];
    find.mockRestore();
    const blocked = path.join(repository.root, "file");
    await writeFile(blocked, "");
    answers.push(await new IndexRefresher(runner, { getWorkFolderAsync: () => Promise.resolve(path.join(blocked, "work")) }).refreshAsync(folders(), new AbortController().signal));
    await rm(inGit("index"));
    answers.push(await refreshAsync());

    assert.deepEqual([answers, await copiesAsync()], [[false, false, false], []]);
  });

  test("fails with git's reason for a copy git can't read, and keeps none", async () => {
    const broken = path.join(repository.root, "broken");
    await writeFile(broken, "not an index, though long enough for git to look at its first bytes");
    vi.spyOn(runner.indexCopies, "findAsync").mockResolvedValueOnce(new IndexCopy(broken, ""));

    await assert.rejects(refreshAsync(), { name: "GitFailedException" });
    assert.deepEqual(await copiesAsync(), []);
  });

  test("gives way to a read, and keeps no copy once it isn't wanted any more", async () => {
    const original = runner.runAsync.bind(runner);
    const stop = new AbortController();
    const endings = [
      async (): Promise<void> => void await runner.statusLanes.runAsync(repository.folder, false, undefined, () => Promise.resolve()),
      (): Promise<void> => Promise.resolve(stop.abort(new Error("no longer watched")))
    ];
    const ended: Promise<void>[] = [];
    vi.spyOn(runner, "runAsync").mockImplementation(async run => {
      const result = await original(run);
      if (Object.isNull(run.indexFile))
        return result;
      const ending = endings.shift();
      if (!Object.isUndefined(ending))
        ended.push(ending());
      run.signal?.throwIfAborted();
      return result;
    });

    await assert.rejects(refreshAsync(stop.signal), RunYieldedException);
    await assert.rejects(refreshAsync(stop.signal), { message: "no longer watched" });
    await Promise.all(ended);
    assert.deepEqual(await copiesAsync(), []);
  });

  test("removes the copies an earlier run left, leaves ones it can't, and fails on any other error", async () => {
    await touchAsync();
    await refreshAsync();
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("held"), { code: "EBUSY", syscall: "rm" }));
    await refresher.clearAsync();
    const held = (await copiesAsync()).length;
    await refresher.clearAsync();
    vi.mocked(rm).mockRejectedValueOnce(new Error("broken"));

    await assert.rejects(refresher.clearAsync(), { message: "broken" });
    assert.deepEqual([held, await copiesAsync()], [1, []]);
  });
});
