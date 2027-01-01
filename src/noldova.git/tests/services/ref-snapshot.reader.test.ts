/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { chmod, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { IndexCopies } from "../../src/services/index-copies.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("RefSnapshotReader", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let folders: RepositoryFolders;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    await template.runGitAsync(["tag", "v1"]);
    await template.runGitAsync(["branch", "side"]);
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ScriptedRunnerFixture(supervisor.context);
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const idOf = async (revision: string): Promise<string> => (await repository.runGitAsync(["rev-parse", revision])).trim();

  test("reads the checked-out branch, HEAD's commit, each local branch and tag, and with the index asked for, its tree", async () => {
    const head = await idOf("HEAD");
    const tag = await idOf("refs/tags/v1");

    const snapshot = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true);

    assert.deepEqual([snapshot.branch, snapshot.head, snapshot.index], ["main", head, (await repository.runGitAsync(["write-tree"])).trim()]);
    assert.deepEqual([...snapshot.refs], [["refs/heads/main", head], ["refs/heads/side", head], ["refs/tags/v1", tag]]);
    assert.equal(snapshot.valueOf("HEAD"), head);
    assert.equal(snapshot.valueOf("refs/heads/gone"), null);
    assert.equal((await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false)).index, null);
  });

  test("reads a detached HEAD as no branch, an unborn branch as no commit, and an index with a conflict as no tree", async () => {
    await repository.runGitAsync(["switch", "--quiet", "--detach"]);
    const detached = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);
    assert.deepEqual([detached.branch, detached.head], [null, await idOf("HEAD")]);

    await repository.runGitAsync(["switch", "--quiet", "--orphan", "fresh"]);
    const unborn = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);
    assert.deepEqual([unborn.branch, unborn.head], ["fresh", null]);

    await repository.runGitAsync(["switch", "--quiet", "--force", "main"]);
    await repository.writeAsync("a.txt", "main\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
    await repository.runGitAsync(["switch", "--quiet", "side"]);
    await repository.writeAsync("a.txt", "side\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Side"]);
    await repository.runGitAsync(["merge", "--quiet", "main"]).catch(() => undefined);
    assert.equal((await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true)).index, null);
  });

  test("reads the index's tree without running the repository's post-index-change hook and without writing its index, and marks the index the tree is of", async () => {
    await repository.writeAsync("c.txt", "c\n");
    await repository.runGitAsync(["update-index", "--add", "c.txt"]);
    const hook = path.join(repository.gitFolder, "hooks", "post-index-change");
    await writeFile(hook, "#!/bin/sh\ntouch \"$(git rev-parse --git-dir)/hook-ran\"\n");
    await chmod(hook, 0o755);

    const mark = await IndexCopies.markAsync(folders.gitFolder);

    const snapshot = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true);

    assert.ok(!(await readdir(repository.gitFolder)).includes("hook-ran"));
    assert.deepEqual([snapshot.indexMark, await IndexCopies.markAsync(folders.gitFolder)], [mark, mark]);
    assert.deepEqual(await readdir(path.join(await supervisor.context.getWorkFolderAsync(), "index-copies")), []);
    assert.equal(snapshot.index, (await repository.runGitAsync(["write-tree"])).trim());
  });

  test("reads an index that isn't there yet as an empty one, and one that can't be read as no tree", async () => {
    const index = path.join(repository.gitFolder, "index");
    await rename(index, path.join(repository.root, "index"));
    const mark = await IndexCopies.markAsync(folders.gitFolder);
    const missing = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true);
    await mkdir(index);
    const unread = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true);

    assert.deepEqual([missing.index, missing.indexMark, unread.index, unread.indexMark], ["4b825dc642cb6eb9a060e54bf8d69288fbee4904", mark, null, null]);
  });

  test("leaves the index's tree unread when the configuration has a hook the read can't switch off", async () => {
    await repository.runGitAsync(["config", "hook.a=b.event", "post-index-change"]);
    await repository.runGitAsync(["config", "hook.a=b.command", "exit 0"]);

    assert.equal((await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true)).index, null);
  });

  test("leaves the index's tree unread, and writes none, when the empty hooks folder can't be made, and passes on any other failure", async () => {
    const file = path.join(repository.root, "file");
    await writeFile(file, "");
    const trees: string[] = [];
    runner.starting = t => trees.push(...t.includes("write-tree") ? [t] : []);
    const cancelled = new DOMException("cancelled", "AbortError");

    const snapshot = await new RefSnapshotReader(runner, { getWorkFolderAsync: () => Promise.resolve(path.join(file, "work")) }).readAsync(folders, true);

    assert.deepEqual([snapshot.index, snapshot.branch, trees], [null, "main", []]);
    await assert.rejects(new RefSnapshotReader(runner, { getWorkFolderAsync: () => Promise.reject(cancelled) }).readAsync(folders, true), cancelled);
    runner.throwing = ["write-tree", cancelled];
    await assert.rejects(new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true), cancelled);
  });

  test("leaves the index's tree unread when the index changes while it is copied", async () => {
    let asked = 0;
    const context = { getWorkFolderAsync: async () => {
      if (++asked === 2) {
        await repository.writeAsync("later.txt", "later\n");
        await repository.runGitAsync(["add", "later.txt"]);
      }
      return await supervisor.context.getWorkFolderAsync();
    } };

    const snapshot = await new RefSnapshotReader(runner, context).readAsync(folders, true);

    assert.deepEqual([asked, snapshot.index, snapshot.indexMark], [2, null, null]);
  });

  test("leaves the index's tree unread when the hooks' settings can't be read", async () => {
    runner.failing = "^hook";
    runner.failingCode = 3;

    assert.equal((await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true)).index, null);
  });

  test("reads which branches have branch settings in the repository's own config, a dotted name whole, and none when it has none", async () => {
    const none = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);
    await repository.runGitAsync(["config", "branch.side.remote", "origin"]);
    await repository.runGitAsync(["config", "branch.side.merge", "refs/heads/side"]);
    await repository.runGitAsync(["config", "branch.team.v1.2.description", "Release"]);
    await repository.runGitAsync(["config", "branchless.key", "value"]);

    const snapshot = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);

    assert.deepEqual([none.settings, snapshot.settings], [new Set(), new Set(["side", "team.v1.2"])]);
  });

  test("reads the branch settings as unknown when their list is cut short, whether git had finished or was stopped", async () => {
    await repository.runGitAsync(["config", "branch.side.remote", "origin"]);
    runner.truncating = "config --local --name-only";
    const finished = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);
    runner.failing = "config --local --name-only";
    runner.failingCode = 128;
    runner.failingTruncated = true;

    const stopped = await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false);

    assert.deepEqual([finished.settings, stopped.settings], [null, null]);
  });

  test("passes on a failure to list the refs, or to read HEAD, its branch or the branch settings, as git's own failure", async () => {
    for (const failing of ["for-each-ref", "symbolic-ref", "rev-parse --verify --quiet HEAD", "config --local --name-only"]) {
      runner.failing = failing;
      runner.failingCode = 128;
      await assert.rejects(new RefSnapshotReader(runner, supervisor.context).readAsync(folders, false), (error: unknown) => error instanceof GitFailedException && error.code === FailureCode.Unavailable);
    }
  });
});
