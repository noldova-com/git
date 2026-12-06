/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, open, readFile, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { GitNames, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { FileInGitFolderException } from "../../src/exceptions/file-in-git-folder.exception.ts";
import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { FileOutsideRepositoryException } from "../../src/exceptions/file-outside-repository.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FileSaving } from "../fixtures/file-saving.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("SaveFileWriter", () => {
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let saving: FileSaving;

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    saving = new FileSaving(repository, new ProgramRunner(supervisor.context));
    cleanUps.add(() => {
      vi.mocked(open).mockReset();
    });
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("is a window-only write that asks nothing, can't be undone, refuses nothing up front and doesn't hold to the status", async () => {
    const writer = new SaveFileWriter("a.txt", "x\n", "a\n");
    writer.refuse();

    assert.deepEqual([writer.method, writer.undo, writer.isBasedOnStatus(), await writer.requestAsync()], [GitNames.saveFileMethod, UndoMode.None, false, null]);
  });

  test("writes the text over a line-feed file as it comes, staging nothing", async () => {
    await saving.saveAsync("a.txt", "saved\nmixed\r\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await repository.runGitAsync(["status", "--porcelain=v1"])], ["saved\nmixed\r\n", " M a.txt\n"]);
  });

  test("keeps a file's byte order mark and its carriage returns, never doubling one the text already has", async () => {
    await repository.writeAsync("a.txt", Buffer.concat([FileSaving.bom, Buffer.from("one\r\ntwo\r\n")]));

    await saving.saveAsync("a.txt", "one\r\nnew\nthree\n", "one\ntwo\n");

    assert.deepEqual(await saving.bytesAsync("a.txt"), Buffer.concat([FileSaving.bom, Buffer.from("one\r\nnew\r\nthree\r\n")]));
  });

  test("keeps each line's own ending in a file of mixed endings, giving new lines the ending most of its lines have", async () => {
    await repository.writeAsync("a.txt", "a\r\nb\nc\r\nd\r\n");
    await repository.writeAsync("b.txt", "a\r\nb\nc\nd\n");

    await saving.saveAsync("a.txt", "a\r\nb\nc\r\nnew\nd\r\n", "a\nb\nc\nd\n");
    await saving.saveAsync("b.txt", "a\r\nb\nnew\nc\nd\n", "a\nb\nc\nd\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await saving.textAsync("b.txt")], ["a\r\nb\nc\r\nnew\r\nd\r\n", "a\r\nb\nnew\nc\nd\n"]);
  });

  test("refuses as changed a file whose text isn't the one the editor opened, isn't UTF-8 or is past 4 MiB, writing nothing", async () => {
    await assert.rejects(saving.saveAsync("a.txt", "x\n", "old\n"), FileSaving.isRefused(FileChangedException));
    await repository.writeAsync("b.txt", Buffer.from("caf\xe9\n", "latin1"));
    await assert.rejects(saving.saveAsync("b.txt", "x\n", "caf\n"), FileSaving.isRefused(FileChangedException));
    const large = "x".repeat(4 * 1024 * 1024 + 1);
    await repository.writeAsync("c.txt", large);
    await assert.rejects(saving.saveAsync("c.txt", "x\n", large), FileSaving.isRefused(FileChangedException));

    assert.deepEqual([await saving.textAsync("a.txt"), (await saving.bytesAsync("b.txt")).toString("latin1")], ["a\n", "caf\xe9\n"]);
  });

  test("refuses a file that is gone, under a gone folder, a folder or a link to a folder, never making one", async () => {
    await mkdir(path.join(repository.folder, "folder"));
    await symlink(path.join(repository.folder, "folder"), path.join(repository.folder, "link.txt"), "junction");

    for (const file of ["gone.txt", path.join("gone", "a.txt"), path.join("a.txt", "b.txt"), "folder", "link.txt"])
      await assert.rejects(saving.saveAsync(file, "x\n", ""), FileSaving.isRefused(FileNotSavableException), file);
    await assert.rejects(saving.bytesAsync("gone.txt"), { code: "ENOENT" });
  });

  test("refuses a link to a file, inside the repository or outside it, leaving its target as it was", async context => {
    context.skip(!await saving.canLinkFilesAsync(), "This Windows account may not make a link to a file.");
    const outside = path.join(repository.root, "outside.txt");
    await writeFile(outside, "x\n");
    await symlink(path.join(repository.folder, "a.txt"), path.join(repository.folder, "inside.txt"), "file");
    await symlink(outside, path.join(repository.folder, "outside.txt"), "file");

    await assert.rejects(saving.saveAsync("inside.txt", "changed\n", "a\n"), FileSaving.isRefused(FileNotSavableException));
    await assert.rejects(saving.saveAsync("outside.txt", "changed\n", "x\n"), FileSaving.isRefused(FileOutsideRepositoryException));

    assert.deepEqual([await saving.textAsync("a.txt"), await readFile(outside, "utf8")], ["a\n", "x\n"]);
  });

  test("refuses a file swapped for another file after it was opened, writing neither", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const target = path.join(repository.folder, "a.txt");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      await rename(target, `${target}.old`);
      await writeFile(target, "a\n");
      return handle;
    });

    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(FileNotSavableException));
    assert.deepEqual([await saving.textAsync("a.txt"), await saving.textAsync("a.txt.old")], ["a\n", "a\n"]);
  });

  test("refuses a file swapped for a link after it was opened, writing neither", async context => {
    context.skip(!await saving.canLinkFilesAsync(), "This Windows account may not make a link to a file.");
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const outside = path.join(repository.root, "outside.txt");
    await writeFile(outside, "a\n");
    const target = path.join(repository.folder, "a.txt");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      await rename(target, `${target}.old`);
      await symlink(outside, target, "file");
      return handle;
    });

    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(FileNotSavableException));
    assert.deepEqual([await saving.textAsync("a.txt.old"), await readFile(outside, "utf8")], ["a\n", "a\n"]);
  });

  test("writes the rest after a short write, and refuses a write that takes nothing", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      const write = handle.write.bind(handle);
      Object.defineProperty(handle, "write", { value: async (buffer: Buffer, offset: number, length: number, position: number) => write(buffer, offset, Math.min(length, 2), position) });
      return handle;
    });
    await saving.saveAsync("a.txt", "changed\n", "a\n");
    const short = await saving.textAsync("a.txt");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      Object.defineProperty(handle, "write", { value: async (buffer: Buffer) => ({ bytesWritten: 0, buffer }) });
      return handle;
    });

    await assert.rejects(saving.saveAsync("a.txt", "again\n", "changed\n"), FileSaving.isRefused(FileNotSavableException));
    assert.equal(short, "changed\n");
  });

  test("passes on a failure to open the file that isn't about its path", async () => {
    const broken = Object.assign(new Error("The disk failed."), { code: "EIO" });
    vi.mocked(open).mockRejectedValueOnce(broken);

    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), (error: unknown) => error === broken);
    assert.equal(await saving.textAsync("a.txt"), "a\n");
  });

  test("refuses to write through a folder link that leads outside the repository", async () => {
    const outside = path.join(repository.root, "outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "x.txt"), "x\n");
    await symlink(outside, path.join(repository.folder, "linked"), "junction");

    await assert.rejects(saving.saveAsync(path.join("linked", "x.txt"), "changed\n", "x\n"), FileSaving.isRefused(FileOutsideRepositoryException));
    assert.equal(await readFile(path.join(outside, "x.txt"), "utf8"), "x\n");
  });

  test("refuses a path in the git folder, by its name or because the repository keeps its git folder there", async () => {
    const config = await saving.textAsync(path.join(".git", "config"));
    await assert.rejects(saving.saveAsync(path.join(".git", "config"), "x\n", config), FileSaving.isRefused(FileInGitFolderException));
    await assert.rejects(saving.saveAsync(".git", "x\n", ""), FileSaving.isRefused(FileInGitFolderException));
    await mkdir(path.join(repository.folder, "store"));
    await repository.writeAsync(path.join("store", "a.txt"), "a\n");
    const top = repository.folder;
    for (const folders of [new RepositoryFolders(top, path.join(top, "store"), path.join(top, ".git")),
      new RepositoryFolders(top, path.join(top, ".git"), path.join(top, "store"))])
      await assert.rejects(saving.saveAsync(path.join("store", "a.txt"), "x\n", "a\n", folders), FileSaving.isRefused(FileInGitFolderException));

    assert.equal(await saving.textAsync(path.join("store", "a.txt")), "a\n");
  });

  test("refuses a file named .git in any case where the git folders are elsewhere, as in a linked worktree", async () => {
    const top = repository.folder;
    await mkdir(path.join(top, "store"));
    const elsewhere = new RepositoryFolders(top, path.join(top, "store"), path.join(top, "store"));
    await mkdir(path.join(top, "sub"));
    await repository.writeAsync(path.join("sub", ".Git"), "gitdir: ../store\n");

    await assert.rejects(saving.saveAsync(path.join("sub", ".Git"), "gitdir: /elsewhere\n", "gitdir: ../store\n", elsewhere),
      FileSaving.isRefused(FileInGitFolderException));
    assert.equal(await saving.textAsync(path.join("sub", ".Git")), "gitdir: ../store\n");
  });

  test("refuses a nested repository's git folder below the top, by its name in any case", async () => {
    const nested = path.join(repository.folder, "vendor", "lib");
    await mkdir(nested, { recursive: true });
    await repository.runGitAsync(["init", "--quiet", nested]);
    const config = await saving.textAsync(path.join("vendor", "lib", ".git", "config"));

    await assert.rejects(saving.saveAsync(path.join("vendor", "lib", ".git", "config"), "[core]\n\tfsmonitor = run\n", config),
      FileSaving.isRefused(FileInGitFolderException));
    assert.equal(await saving.textAsync(path.join("vendor", "lib", ".git", "config")), config);
  });

  test("refuses a name with a colon as Windows reads it before it opens anything", async () => {
    const folders = await saving.foldersAsync();
    const platform = process.platform;
    Object.defineProperty(process, "platform", { value: "win32" });
    cleanUps.add(async () => {
      Object.defineProperty(process, "platform", { value: platform });
    });

    await assert.rejects(saving.saveAsync("a.txt:x", "x\n", "a\n", folders), FileSaving.isRefused(FileNotSavableException));
    assert.deepEqual(vi.mocked(open).mock.calls, []);
  });

  test("refuses a Windows stream name, such as a .git file's data stream, and a short name that leads into a git folder", async context => {
    context.skip(process.platform !== "win32", "Only Windows names a file's data stream after a colon or gives files short names.");
    await assert.rejects(saving.saveAsync(".git::$DATA", "x\n", ""), FileSaving.isRefused(FileNotSavableException));
    await assert.rejects(saving.saveAsync("a.txt::$DATA", "x\n", "a\n"), FileSaving.isRefused(FileNotSavableException));
    const nested = path.join(repository.folder, "vendor");
    await mkdir(nested);
    await repository.runGitAsync(["init", "--quiet", nested]);
    const short = execFileSync("powershell.exe", ["-NoProfile", "-Command",
      `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${path.join(nested, ".git")}').ShortPath`], { encoding: "utf8", windowsHide: true }).trim();
    context.skip(path.basename(short).toLowerCase() === ".git", "This volume keeps no short names.");
    const config = await saving.textAsync(path.join("vendor", ".git", "config"));

    await assert.rejects(saving.saveAsync(path.join("vendor", path.basename(short), "config"), "x\n", config), FileSaving.isRefused(FileInGitFolderException));
    assert.equal(await saving.textAsync("a.txt"), "a\n");
  });
});
