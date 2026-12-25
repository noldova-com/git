/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { DataDirectory } from "@noldova/desktop.runtime";

import { AppDatabases } from "../../src/services/app-databases.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("AppDatabases", () => {
  const cleanUps: CleanUps = new CleanUps();
  let root: string;
  let directory: DataDirectory;
  let databases: AppDatabases;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "git-app-databases-"));
    cleanUps.add(() => rm(root, { recursive: true, force: true }));
    directory = new DataDirectory(path.join(root, "data"));
    databases = new AppDatabases(directory);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const writeAsync = async (file: string): Promise<string> => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "content");
    return file;
  };
  const includedAsync = (files: readonly string[], among: AppDatabases = databases): Promise<boolean[]> => Promise.all(files.map(t => among.includesAsync(t)));

  test("finds each of the app's databases, with the files SQLite keeps beside them, and no other file", async () => {
    const notes = directory.locateModuleDatabase("notes");
    const own = [directory.ownershipDatabase, directory.shellDatabase, path.join(directory.backupsFolder, ".backup-guard"), notes,
      path.join(path.dirname(notes), "second.sqlite")];
    const files = await Promise.all(own.flatMap(t => ["", "-wal", "-shm", "-journal"].map(u => writeAsync(`${t}${u}`))));
    const others = await Promise.all([path.join(path.dirname(notes), "picture.png"), path.join(directory.modulesFolder, "file.sqlite"), path.join(directory.workFolder, "a.sqlite"),
      path.join(root, "notes.sqlite")].map(t => writeAsync(t)));

    assert.deepEqual([await includedAsync(files), await includedAsync(others)], [files.map(() => true), others.map(() => false)]);
  });

  test("finds a database by another name, and none on Windows, where closing a file keeps SQLite's lock", async () => {
    const database = await writeAsync(directory.locateModuleDatabase("notes"));
    const linked = path.join(root, "linked.txt");
    await link(database, linked);
    const folder = directory.locateModuleFolder("git");

    assert.deepEqual([await includedAsync([linked], AppDatabases.of(folder, "linux")), await includedAsync([linked], AppDatabases.of(folder, "darwin")),
      await includedAsync([linked], AppDatabases.of(folder, "win32")), await includedAsync([linked], AppDatabases.none)], [[true], [true], [false], [false]]);
  });

  test("finds none without a data directory, nor a file that is gone", async () => {
    const other = await writeAsync(path.join(root, "other.txt"));

    assert.deepEqual(await includedAsync([other, path.join(root, "gone.txt")]), [false, false]);
  });

  test("passes on a failure to read the data directory, so no file is taken for another one", async () => {
    const other = await writeAsync(path.join(root, "other.txt"));
    const denied = Object.assign(new Error("denied"), { code: "EACCES" });
    vi.mocked(readdir).mockRejectedValueOnce(denied);

    await assert.rejects(databases.includesAsync(other), denied);
  });
});
