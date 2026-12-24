/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { ScanEnd } from "@noldova/git.protocol";

import { HomeFolder } from "../../src/models/home-folder.ts";
import { Resources } from "../../src/resources.ts";
import { RepositoryScanWalk } from "../../src/services/repository-scan-walk.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("RepositoryScanWalk", () => {
  const cleanUps: CleanUps = new CleanUps();
  let work: string;
  let stop: AbortController;
  let walk: RepositoryScanWalk;

  const walkAsync = async (depth: number): Promise<ScanEnd> => await walk.walkAsync(work, await RepositoryScanWalk.readFolderAsync(work), depth);
  const foundAsync = async (depth: number): Promise<readonly string[]> => {
    assert.equal(await walkAsync(depth), ScanEnd.Complete);
    return walk.found.map(t => path.relative(work, t).split(path.sep).join("/"));
  };
  const makeAsync = async (...folders: readonly string[]): Promise<void> => {
    for (const folder of folders)
      await mkdir(path.join(work, folder), { recursive: true });
  };

  beforeEach(async () => {
    work = await realpath(await mkdtemp(path.join(tmpdir(), "git-scan-walk-")));
    cleanUps.add(() => rm(work, { recursive: true, force: true }));
    cleanUps.add(() => void vi.mocked(readdir).mockReset());
    stop = new AbortController();
    walk = new RepositoryScanWalk(stop.signal, new HomeFolder(work, new Set(["private"])));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("lists a folder's entries by name, whatever order the system reads them in", async () => {
    await makeAsync("b", "C", "a");
    await writeFile(path.join(work, "aa.txt"), "");
    const entries = await readdir(work, { withFileTypes: true });
    const names = ["C", "a", "aa.txt", "b"];

    for (const order of [names, names.toReversed()]) {
      vi.mocked(readdir).mockImplementationOnce(() => Promise.resolve(order.flatMap(t => entries.filter(entry => entry.name === t))) as never);
      assert.deepEqual((await RepositoryScanWalk.readFolderAsync(work)).map(t => t.name), names);
    }
  });

  test("finds each repository before the ones inside it, down to the depth it's given", async () => {
    await makeAsync("b/.git", "a/.git", "a/inner/.git", "c/d/e/.git");

    assert.deepEqual(await foundAsync(2), ["a", "a/inner", "b"]);
  });

  test("counts a .git file, as a linked worktree has, and no file at the top", async () => {
    await makeAsync("linked");
    await writeFile(path.join(work, "linked", ".git"), "gitdir: elsewhere\n");
    await writeFile(path.join(work, "notes.txt"), "");

    assert.deepEqual(await foundAsync(1), ["linked"]);
  });

  test("never reads a folder of packages or builds, nor one the system guards in the home folder", async () => {
    await makeAsync("node_modules/x/.git", "private/x/.git", "site/private/x/.git");

    const found = await foundAsync(3);

    assert.deepEqual(found, ["site/private/x"]);
    const read = vi.mocked(readdir).mock.calls.map(t => path.relative(work, String(t[0])));
    assert.deepEqual(read.filter(t => t.startsWith("node_modules") || t.startsWith("private")), []);
  });

  test("goes past a subfolder that is gone or refused, and fails on any other error", async () => {
    await makeAsync("a", "b", "c/.git");
    const failure = (code: string): Error => Object.assign(new Error(code), { code, syscall: "scandir" });
    const entries = await RepositoryScanWalk.readFolderAsync(work);
    vi.mocked(readdir).mockRejectedValueOnce(failure("ENOENT")).mockRejectedValueOnce(failure("EACCES"));

    assert.deepEqual([await walk.walkAsync(work, entries, 1), walk.found], [ScanEnd.Complete, [path.join(work, "c")]]);
    vi.mocked(readdir).mockRejectedValueOnce(failure("EIO"));
    await assert.rejects(walk.walkAsync(work, entries, 1), { code: "EIO" });
  });

  test("ends at the limit of repositories, also inside a repository, and at the limit of folders", async () => {
    await makeAsync("outer/.git", "outer/inner/.git");
    walk.found.push(...Array.from({ length: Resources.scanRepositoriesLimit - 1 }, () => "earlier"));
    const repositories: ScanEnd = await walkAsync(2);
    const last = walk.found.at(-1);
    const entries = await RepositoryScanWalk.readFolderAsync(work);
    vi.mocked(readdir).mockResolvedValue([]);
    const wide = new RepositoryScanWalk(stop.signal, new HomeFolder(work, new Set()));

    const folders: ScanEnd = await wide.walkAsync(work, Array.from({ length: Resources.scanFoldersLimit + 1 }, () => entries).flat(), 1);

    assert.deepEqual([repositories, last, folders, wide.found], [ScanEnd.RepositoryLimit, path.join(work, "outer"), ScanEnd.FolderLimit, []]);
  });

  test("stops at the folder where it's cancelled", async () => {
    await makeAsync("a/.git", "b/.git");
    const entries = await RepositoryScanWalk.readFolderAsync(work);
    const { readdir: realReaddir } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(readdir).mockImplementationOnce(async (folder, options) => {
      stop.abort();
      return await realReaddir(folder, options);
    });

    await assert.rejects(walk.walkAsync(work, entries, 1), { name: "AbortError" });

    assert.deepEqual(walk.found, [path.join(work, "a")]);
  });
});
