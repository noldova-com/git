/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { FileInGitFolderException } from "../../src/exceptions/file-in-git-folder.exception.ts";
import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { FileOutsideRepositoryException } from "../../src/exceptions/file-outside-repository.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { WorktreeFile } from "../../src/services/worktree-file.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";

describe("WorktreeFile", () => {
  const cleanUps: CleanUps = new CleanUps();
  let root: string;
  let folders: RepositoryFolders;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "git-worktree-file-")));
    cleanUps.add(() => rm(root, { recursive: true, force: true }));
    folders = new RepositoryFolders(path.join(root, "work"), path.join(root, "work", "store", "worktrees", "w"), path.join(root, "work", "store"));
    await mkdir(folders.gitFolder, { recursive: true });
    await mkdir(path.join(folders.top, "docs"));
    await mkdir(path.join(root, "outside"));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("answers the real path of a file, there or not, through a folder link that stays in the repository", async () => {
    await writeFile(path.join(folders.top, "docs", "a.txt"), "a\n");
    await symlink(path.join(folders.top, "docs"), path.join(folders.top, "linked"), "junction");

    const targets = await Promise.all(["docs/a.txt", "docs/new.txt", "linked/a.txt"].map(t => WorktreeFile.targetAsync(folders, t)));

    assert.deepEqual(targets, ["a.txt", "new.txt", "a.txt"].map(t => path.join(folders.top, "docs", t)));
  });

  test("refuses a file outside the repository, by its path or through a folder link", async () => {
    await symlink(path.join(root, "outside"), path.join(folders.top, "linked"), "junction");

    for (const file of ["../a.txt", "../outside/a.txt", "linked/a.txt", "linked"])
      await assert.rejects(WorktreeFile.targetAsync(folders, file), t => t instanceof FileOutsideRepositoryException, file);
  });

  test("refuses a file in either git folder wherever it is, and any .git below the top in any case", async () => {
    await mkdir(path.join(folders.top, "docs", ".git"));

    for (const file of ["store/config", "store/worktrees/w/HEAD", "docs/.git/config", "docs/.Git", ".GIT"])
      await assert.rejects(WorktreeFile.targetAsync(folders, file), t => t instanceof FileInGitFolderException, file);
  });

  test("fails for a file whose folder isn't there", async () => {
    await assert.rejects(WorktreeFile.targetAsync(folders, "gone/a.txt"), { code: "ENOENT" });
  });

  test("refuses a name with a colon on Windows, where it names a file's stream", async () => {
    const platform = process.platform;
    Object.defineProperty(process, "platform", { value: "win32" });
    cleanUps.add(() => {
      Object.defineProperty(process, "platform", { value: platform });
    });

    await assert.rejects(WorktreeFile.targetAsync(folders, "docs/a.txt:stream"), t => t instanceof FileNotSavableException);
  });

  test("writes the text as UTF-8 over a file or as a new one, and nothing outside the repository", async () => {
    await WorktreeFile.writeTextAsync(folders, AppDatabases.none, "docs/a.txt", "a longer text\n");
    await WorktreeFile.writeTextAsync(folders, AppDatabases.none, "docs/a.txt", "caf\u00e9\n");
    await assert.rejects(WorktreeFile.writeTextAsync(folders, AppDatabases.none, "../a.txt", "x\n"), t => t instanceof FileOutsideRepositoryException);

    assert.deepEqual(await readFile(path.join(folders.top, "docs", "a.txt")), Buffer.from([0x63, 0x61, 0x66, 0xc3, 0xa9, 0x0a]));
    await assert.rejects(readFile(path.join(root, "a.txt")), { code: "ENOENT" });
  });

  test("writes nothing over one of the app's databases", async () => {
    const linked = await LinkedDatabase.createAsync("kept\n", cleanUps);
    await linked.linkAsync(folders.top, "docs", "a.txt");

    await assert.rejects(WorktreeFile.writeTextAsync(folders, linked.databases, "docs/a.txt", "x\n"),
      { name: "FileNotSavableException", message: "The file is one of the app's own databases, so the module doesn't save it. Nothing changed." });
    assert.equal(await linked.textAsync(), "kept\n");
  });
});
