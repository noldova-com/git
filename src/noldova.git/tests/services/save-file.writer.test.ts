/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { GitNames, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { FileInGitFolderException } from "../../src/exceptions/file-in-git-folder.exception.ts";
import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { FileOutsideRepositoryException } from "../../src/exceptions/file-outside-repository.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("SaveFileWriter", () => {
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let repositories: RepositoryReader;

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    const runner = new ProgramRunner(supervisor.context);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const bom: Buffer = Buffer.from([0xef, 0xbb, 0xbf]);
  const saveAsync = async (file: string, text: string, expected: string): Promise<void> =>
    await new SaveFileWriter(file, text, expected).runAsync(await repositories.readAsync(repository.folder));
  const bytesAsync = (file: string): Promise<Buffer> => readFile(path.join(repository.folder, file));
  const isRefused = (type: new () => Error) => (error: unknown): boolean => error instanceof type;

  test("is a window-only write that asks nothing, can't be undone, refuses nothing up front and doesn't hold to the status", async () => {
    const writer = new SaveFileWriter("a.txt", "x\n", "a\n");
    writer.refuse();

    assert.deepEqual([writer.method, writer.undo, writer.isBasedOnStatus(), await writer.requestAsync()], [GitNames.saveFileMethod, UndoMode.None, false, null]);
  });

  test("writes the text over a line-feed file as it comes, staging nothing", async () => {
    await saveAsync("a.txt", "saved\nmixed\r\n", "a\n");

    assert.deepEqual([(await bytesAsync("a.txt")).toString("utf8"), await repository.runGitAsync(["status", "--porcelain=v1"])], ["saved\nmixed\r\n", " M a.txt\n"]);
  });

  test("keeps a file's byte order mark and its carriage returns, never doubling one the text already has", async () => {
    await repository.writeAsync("a.txt", Buffer.concat([bom, Buffer.from("one\r\ntwo\r\n")]));

    await saveAsync("a.txt", "one\r\nnew\nthree\n", "one\ntwo\n");

    assert.deepEqual(await bytesAsync("a.txt"), Buffer.concat([bom, Buffer.from("one\r\nnew\r\nthree\r\n")]));
  });

  test("refuses as changed a file whose text isn't the one the editor opened, isn't UTF-8 or is past 4 MiB, writing nothing", async () => {
    await assert.rejects(saveAsync("a.txt", "x\n", "old\n"), isRefused(FileChangedException));
    await repository.writeAsync("b.txt", Buffer.from("caf\xe9\n", "latin1"));
    await assert.rejects(saveAsync("b.txt", "x\n", "caf\n"), isRefused(FileChangedException));
    const large = "x".repeat(4 * 1024 * 1024 + 1);
    await repository.writeAsync("c.txt", large);
    await assert.rejects(saveAsync("c.txt", "x\n", large), isRefused(FileChangedException));

    assert.deepEqual([(await bytesAsync("a.txt")).toString("utf8"), (await bytesAsync("b.txt")).toString("latin1")], ["a\n", "caf\xe9\n"]);
  });

  test("refuses a file that is gone, under a gone folder, a folder or a link, never making one", async () => {
    await mkdir(path.join(repository.folder, "folder"));
    await symlink(path.join(repository.folder, "folder"), path.join(repository.folder, "link.txt"), "junction");

    for (const file of ["gone.txt", path.join("gone", "a.txt"), path.join("a.txt", "b.txt"), "folder", "link.txt"])
      await assert.rejects(saveAsync(file, "x\n", ""), isRefused(FileNotSavableException), file);
    await assert.rejects(bytesAsync("gone.txt"), { code: "ENOENT" });
  });

  test("refuses to write through a folder link that leads outside the repository", async () => {
    const outside = path.join(repository.root, "outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "x.txt"), "x\n");
    await symlink(outside, path.join(repository.folder, "linked"), "junction");

    await assert.rejects(saveAsync(path.join("linked", "x.txt"), "changed\n", "x\n"), isRefused(FileOutsideRepositoryException));
    assert.equal(await readFile(path.join(outside, "x.txt"), "utf8"), "x\n");
  });

  test("refuses a path in the git folder, by its name or because the repository keeps its git folder there", async () => {
    const config = await bytesAsync(path.join(".git", "config"));
    await assert.rejects(saveAsync(path.join(".git", "config"), "x\n", config.toString("utf8")), isRefused(FileInGitFolderException));
    await assert.rejects(saveAsync(".git", "x\n", ""), isRefused(FileInGitFolderException));
    await mkdir(path.join(repository.folder, "store"));
    await repository.writeAsync(path.join("store", "a.txt"), "a\n");
    const top = repository.folder;
    for (const folders of [new RepositoryFolders(top, path.join(top, "store"), path.join(top, ".git")),
      new RepositoryFolders(top, path.join(top, ".git"), path.join(top, "store"))])
      await assert.rejects(new SaveFileWriter(path.join("store", "a.txt"), "x\n", "a\n").runAsync(folders), isRefused(FileInGitFolderException));

    assert.equal((await bytesAsync(path.join("store", "a.txt"))).toString("utf8"), "a\n");
  });
});
