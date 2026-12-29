/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, link, mkdir, readdir, readFile, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import "@noldova/context.core";

import { FilterNotSwitchableException } from "../../src/exceptions/filter-not-switchable.exception.ts";
import { RunYieldedException } from "../../src/exceptions/run-yielded.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { IndexRefresher } from "../../src/services/index-refresher.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

const OLD: number = 1_000_000_000;

describe("IndexRefresher", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let runner: ProgramRunner;
  let refresher: IndexRefresher;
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
    const supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    refresher = new IndexRefresher(runner);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await cleanUps.runAsync();
  });

  const folders = (): RepositoryFolders => new RepositoryFolders(repository.folder, repository.gitFolder, repository.gitFolder);
  const inGit = (name: string): string => path.join(repository.gitFolder, name);
  const touchAsync = async (seconds: number = OLD): Promise<void> => await utimes(path.join(repository.folder, "a.txt"), seconds, seconds);
  // The files whose times the index doesn't know, which diff-files names without reading them.
  const unknownAsync = async (): Promise<string> => (await repository.runGitAsync(["diff-files", "--name-only"])).trim();
  const ownFilesAsync = async (): Promise<readonly string[]> => (await readdir(repository.gitFolder)).filter(t => t.startsWith("noldova-") || t === "index.lock");
  // Does something in the moment between git's refresh of the copy and the copy taking the index's place.
  const afterRefresh = (work: () => Promise<unknown>): void => {
    const original = runner.runAsync.bind(runner);
    vi.spyOn(runner, "runAsync").mockImplementation(async run => {
      const result = await original(run);
      if (!Object.isNull(run.indexFile))
        await work();
      return result;
    });
  };

  test("saves the times of files that haven't changed, keeps what is staged and the index's mode, and leaves no file of its own", async () => {
    await repository.writeAsync("staged.txt", "staged\n");
    await repository.runGitAsync(["add", "staged.txt"]);
    await touchAsync();
    const staged = await repository.runGitAsync(["ls-files", "--stage"]);
    const { mode } = await stat(inGit("index"));
    const before = await unknownAsync();
    const isReplaced = await refresher.refreshAsync(folders());

    assert.deepEqual([before, isReplaced, await unknownAsync()], ["a.txt", true, ""]);
    assert.deepEqual([await repository.runGitAsync(["ls-files", "--stage"]), (await stat(inGit("index"))).mode, await ownFilesAsync()], [staged, mode, []]);
  });

  test("runs none of the repository's hooks", async () => {
    await mkdir(inGit("hooks"), { recursive: true });
    await writeFile(inGit("hooks/post-index-change"), "#!/bin/sh\ntouch \"$GIT_DIR/ran\" .git/ran\n");
    await chmod(inGit("hooks/post-index-change"), 0o755);
    await touchAsync();
    const isReplaced = await refresher.refreshAsync(folders());

    assert.deepEqual([isReplaced, (await readdir(repository.gitFolder)).includes("ran")], [true, false]);
  });

  test("still shows a file that changed to the same size in the moment its index was written", async () => {
    const moment = 1_500_000_000.5;
    // Only the size and the time to the second tell a file apart, as on a disk that keeps no more.
    await repository.runGitAsync(["config", "core.checkStat", "minimal"]);
    await repository.runGitAsync(["config", "core.trustctime", "false"]);
    const file = path.join(repository.folder, "b.txt");
    await writeFile(file, "one\n");
    await utimes(file, moment, moment);
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
    await touchAsync();
    await writeFile(file, "two\n");
    await utimes(file, moment, moment);
    await utimes(inGit("index"), moment, moment);
    const isReplaced = await refresher.refreshAsync(folders());

    assert.deepEqual([isReplaced, (await repository.runGitAsync(["--no-optional-locks", "status", "--porcelain"])).trimEnd()], [true, " M b.txt"]);
  });

  test("leaves an index alone that git has nothing to add to", async () => {
    await touchAsync();
    const answers = [await refresher.refreshAsync(folders()), await refresher.refreshAsync(folders())];

    assert.deepEqual([answers, await ownFilesAsync()], [[true, false], []]);
  });

  test("tells a part of the index from a file named like one", async () => {
    for (const name of ["link", "sdir", "UNTR", "FSMN"])
      await repository.writeAsync(name, "text\n");
    await repository.runGitAsync(["add", "."]);
    await touchAsync();

    assert.equal(await refresher.refreshAsync(folders()), true);
  });

  const withPartAsync = async (name: string): Promise<void> => {
    const index = await readFile(inGit("index"));
    const part = Buffer.concat([Buffer.from(name), Buffer.from([0, 0, 0, 4]), Buffer.alloc(4)]);
    const body = Buffer.concat([index.subarray(0, -20), part]);
    await writeFile(inGit("index"), Buffer.concat([body, createHash("sha1").update(body).digest()]));
  };
  const unusual: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["git holds its lock", () => writeFile(inGit("index.lock"), "")],
    ["a merge is in progress", () => writeFile(inGit("MERGE_HEAD"), `${"a".repeat(40)}\n`)],
    ["it is split", () => repository.runGitAsync(["update-index", "--split-index"])],
    ["it holds the untracked cache", () => repository.runGitAsync(["update-index", "--force-untracked-cache"])],
    ["it is sparse", () => withPartAsync("sdir")],
    ["it holds the file system monitor's part", () => withPartAsync("FSMN")],
    ["it isn't an index git wrote", () => writeFile(inGit("index"), "not an index")],
    ["another name leads to the same file", () => link(inGit("index"), path.join(repository.root, "other"))],
    ["the repository's configuration sets a filter", () => repository.runGitAsync(["config", "filter.own.clean", "cat"])],
    ["there is none", () => rm(inGit("index"))]
  ];
  test.each(unusual)("leaves the index alone when %s", async (_, prepareAsync) => {
    await prepareAsync();
    await touchAsync();
    const before = await readFile(inGit("index")).catch(() => null);
    const names = await ownFilesAsync();
    const isReplaced = await refresher.refreshAsync(folders());

    assert.deepEqual([isReplaced, await readFile(inGit("index")).catch(() => null), await ownFilesAsync()], [false, before, names]);
  });

  test("leaves the index alone when it is a link", async context => {
    context.skip(process.platform === "win32", "A link needs a right on Windows that a person may not have.");
    const target = path.join(repository.root, "real-index");
    await rename(inGit("index"), target);
    await symlink(target, inGit("index"));
    await touchAsync();
    const before = await readFile(target);

    assert.deepEqual([await refresher.refreshAsync(folders()), await readFile(target), await ownFilesAsync()], [false, before, []]);
  });

  test("leaves the index alone in a git folder it can't write", async context => {
    context.skip(process.platform === "win32" || process.getuid?.() === 0, "The system lets this person write there anyway.");
    await touchAsync();
    await chmod(repository.gitFolder, 0o555);
    const isReplaced = await refresher.refreshAsync(folders()).finally(() => chmod(repository.gitFolder, 0o755));

    assert.deepEqual([isReplaced, await ownFilesAsync()], [false, []]);
  });

  test("leaves the index alone when its time, rounded, would be later", async context => {
    context.skip(process.platform === "win32", "Windows keeps no time before 1970 for every disk.");
    await touchAsync();
    await utimes(inGit("index"), new Date(-1_500), new Date(-1_500));

    assert.deepEqual([await refresher.refreshAsync(folders()), await ownFilesAsync()], [false, []]);
  });

  test("fails for a filter that can't be switched off, and leaves the index alone", async () => {
    await repository.runGitAsync(["config", "filter.a=b.clean", "cat"]);
    await touchAsync();
    const before = await readFile(inGit("index"));

    await assert.rejects(refresher.refreshAsync(folders()), FilterNotSwitchableException);
    assert.deepEqual([await readFile(inGit("index")), await ownFilesAsync()], [before, []]);
  });

  test("throws its copy away when the index changes, goes or is locked while git refreshes the copy, and keeps what was staged", async () => {
    await touchAsync();
    await repository.writeAsync("new.txt", "new\n");
    afterRefresh(() => repository.runGitAsync(["add", "new.txt"]));
    const changed = await refresher.refreshAsync(folders());
    const staged = await repository.runGitAsync(["ls-files", "new.txt"]);
    const afterChange = await ownFilesAsync();
    vi.restoreAllMocks();
    afterRefresh(() => writeFile(inGit("index.lock"), "another's"));
    const locked = await refresher.refreshAsync(folders());
    const lock = await readFile(inGit("index.lock"), "utf8");
    const afterLock = await ownFilesAsync();
    await rm(inGit("index.lock"));
    vi.restoreAllMocks();
    afterRefresh(() => rm(inGit("index")));
    const gone = await refresher.refreshAsync(folders());

    assert.deepEqual([changed, staged, afterChange], [false, "new.txt\n", []]);
    assert.deepEqual([locked, lock, afterLock], [false, "another's", ["index.lock"]]);
    assert.deepEqual([gone, await ownFilesAsync(), (await readdir(repository.gitFolder)).includes("index")], [false, [], false]);
  });

  test("gives way to another read of the worktree, and removes its copy", async () => {
    await touchAsync();
    const before = await readFile(inGit("index"));
    const original = runner.runAsync.bind(runner);
    let read: Promise<string> = Promise.resolve("");
    vi.spyOn(runner, "runAsync").mockImplementation(async run => {
      if (!Object.isNull(run.indexFile))
        read = runner.statusLanes.runAsync(repository.folder, false, undefined, () => Promise.resolve("read"));
      return await original(run);
    });

    await assert.rejects(refresher.refreshAsync(folders()), RunYieldedException);
    assert.deepEqual([await read, await readFile(inGit("index")), await ownFilesAsync()], ["read", before, []]);
  });

  test("loses nothing that is staged or committed beside it", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `file-${i}.txt`);
    let isDone = false;
    const gitAsync = async (gitArguments: readonly string[]): Promise<void> => {
      for (;;) {
        try {
          await repository.runGitAsync(gitArguments);
          return;
        } catch (error) {
          if (!String(error).includes("index.lock"))
            throw error;
        }
      }
    };
    const refreshingAsync = async (): Promise<number> => {
      let replaced = 0;
      for (let count = 0; !isDone; count++) {
        await touchAsync(OLD + count);
        if (await refresher.refreshAsync(folders()))
          replaced++;
      }
      return replaced;
    };
    const refreshing = refreshingAsync();
    try {
      for (const name of names) {
        await repository.writeAsync(name, `${name}\n`);
        await gitAsync(["add", name]);
        await gitAsync(["commit", "--quiet", "-m", name]);
      }
      await repository.writeAsync("last.txt", "last\n");
      await gitAsync(["add", "last.txt"]);
    } finally {
      isDone = true;
    }
    await refreshing;

    assert.deepEqual((await repository.runGitAsync(["ls-tree", "--name-only", "HEAD"])).trim().split("\n"), ["a.txt", ...names].toSorted());
    assert.equal((await repository.runGitAsync(["status", "--porcelain"])).trimEnd(), "A  last.txt");
    assert.deepEqual(await ownFilesAsync(), []);
  });

  describe("after an app that ended", () => {
    const computer = createHash("sha256").update(hostname()).digest("hex").slice(0, 8);
    const id = "00000000-0000-4000-8000-000000000000";
    const endedProcess = (): number => spawnSync(process.execPath, ["--version"]).pid;

    test("removes its copies, and the lock that is the same file as one", async () => {
      const copy = inGit(`noldova-index-${computer}-${endedProcess()}-${id}`);
      await writeFile(copy, "copy");
      await writeFile(`${copy}.lock`, "git's own");
      await link(copy, inGit("index.lock"));
      await IndexRefresher.removeLeftoversAsync(repository.gitFolder);

      assert.deepEqual(await ownFilesAsync(), []);
    });

    test("keeps another's lock, a running app's copy and another computer's", async () => {
      const kept = [`noldova-index-${computer}-${process.pid}-${id}`, `noldova-index-${computer}-${process.ppid}-${id}`, `noldova-index-00000000-${endedProcess()}-${id}`];
      for (const name of [...kept, "index.lock", `noldova-index-${computer}-${endedProcess()}-${id}`])
        await writeFile(inGit(name), name);
      await IndexRefresher.removeLeftoversAsync(repository.gitFolder);

      assert.deepEqual((await ownFilesAsync()).toSorted(), [...kept, "index.lock"].toSorted());
    });

    test("leaves a copy it can't remove for the next start, and removes the others", async context => {
      context.skip(process.platform === "win32" || process.getuid?.() === 0, "The system lets this person remove it anyway.");
      const stuck = `noldova-index-${computer}-${endedProcess()}-${id}`;
      await mkdir(inGit(stuck));
      await writeFile(path.join(inGit(stuck), "file"), "");
      await chmod(inGit(stuck), 0o555);
      for (const last of ["1", "f"])
        await writeFile(inGit(`${stuck.slice(0, -1)}${last}`), "copy");
      await IndexRefresher.removeLeftoversAsync(repository.gitFolder);
      const left = await ownFilesAsync();
      await chmod(inGit(stuck), 0o755);

      assert.deepEqual(left, [stuck]);
    });

    test("finds nothing in a folder that is gone", async () => {
      await IndexRefresher.removeLeftoversAsync(path.join(repository.root, "gone"));

      assert.equal(await IndexRefresher.markAsync(path.join(repository.root, "gone")), null);
    });
  });
});
