/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, link, mkdir, open, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { GitNames, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { FileInGitFolderException } from "../../src/exceptions/file-in-git-folder.exception.ts";
import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { FileOutsideRepositoryException } from "../../src/exceptions/file-outside-repository.exception.ts";
import { SaveCutShortException } from "../../src/exceptions/save-cut-short.exception.ts";
import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import { AccessLists } from "../fixtures/access-lists.fixture.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCopier } from "../fixtures/fake-copier.fixture.ts";
import { FileSaving } from "../fixtures/file-saving.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("SaveFileWriter", () => {
  const fileCleanUps: CleanUps = new CleanUps();
  const cleanUps: CleanUps = new CleanUps();
  let template: RepositoryFixture;
  let supervisor: DesktopFixture;
  let repository: RepositoryFixture;
  let saving: FileSaving;

  // One supervisor for the whole file, since making and closing one waits for the disk about twelve times.
  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    fileCleanUps.add(() => template.disposeAsync());
    supervisor = await DesktopFixture.createAsync(template.supervisorEnvironment());
    fileCleanUps.add(() => supervisor.disposeAsync());
  });

  afterAll(async () => {
    await fileCleanUps.runAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    saving = new FileSaving(repository, new FileCopier(supervisor.context, process.platform));
    cleanUps.add(() => {
      vi.mocked(open).mockReset();
      vi.mocked(rename).mockReset();
      vi.mocked(rm).mockReset();
    });
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("is a window-only write that asks nothing, can't be undone, refuses nothing up front and doesn't hold to the status", async () => {
    const writer = new SaveFileWriter(saving.copier, AppDatabases.none, "a.txt", "x\n", "a\n");
    writer.refuse();

    assert.deepEqual([writer.method, writer.undo, writer.isBasedOnStatus(), await writer.requestAsync()], [GitNames.saveFileMethod, UndoMode.None, false, null]);
  });

  test("saves in the folders git names for the repository", async () => {
    const runner = new ProgramRunner(supervisor.context);

    assert.deepEqual(saving.folders, await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder));
  });

  test("gives pasted lines the file's line feeds without staging the file", async () => {
    await saving.saveAsync("a.txt", "saved\nmixed\r\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await repository.runGitAsync(["status", "--porcelain=v1"])], ["saved\nmixed\n", " M a.txt\n"]);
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
    await saving.saveAsync("b.txt", "a\r\nb\nnew\r\nc\nd\n", "a\nb\nc\nd\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await saving.textAsync("b.txt")], ["a\r\nb\nc\r\nnew\r\nd\r\n", "a\r\nb\nnew\nc\nd\n"]);
  });

  test("uses the new disk endings for typing and Enter after another editor switches between LF and CRLF", async () => {
    for (const [opened, disk] of [["\r\n", "\n"], ["\n", "\r\n"]] as const) {
      const original = ["one", "two", ""];
      const edited = ["one!", "new", "two", ""];
      await repository.writeAsync("a.txt", original.join(disk));

      await saving.saveAsync("a.txt", edited.join(opened), original.join(opened));

      assert.equal(await saving.textAsync("a.txt"), edited.join(disk));
    }
  });

  test("keeps the current mixed endings on unchanged lines around an insertion", async () => {
    await repository.writeAsync("a.txt", "same\nmiddle\r\nsame\r\n");

    await saving.saveAsync("a.txt", "same\r\nnew\nmiddle\nsame\n", "same\r\nmiddle\nsame\n");

    assert.equal(await saving.textAsync("a.txt"), "same\nnew\r\nmiddle\r\nsame\r\n");
  });

  test("allows exactly 4 MiB and refuses one byte more before writing, including UTF-8, the mark and the restored CRLF", async () => {
    await repository.writeAsync("a.txt", Buffer.concat([FileSaving.bom, Buffer.from("a\r\n")]));
    const text = "é" + "x".repeat(4 * 1024 * 1024 - 7) + "\n";
    await saving.saveAsync("a.txt", text, "a\n");
    const saved = await saving.bytesAsync("a.txt");
    assert.equal(saved.length, 4 * 1024 * 1024);

    await assert.rejects(saving.saveAsync("a.txt", "x" + text, text), error => error instanceof FileNotSavableException && error.message.includes("4 MiB"));

    assert.equal((await saving.bytesAsync("a.txt")).equals(saved), true);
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

  class Written {
    public readonly bytesWritten: number;

    public constructor(bytesWritten: number) {
      this.bytesWritten = bytesWritten;
    }
  }
  type Write = Promise<Written>;
  // The file's handle, opened first, with another write: what each write in turn does, the real one once the list ends.
  const writeThrough = async (...writes: readonly ((write: (count: number) => Write) => Write)[]): Promise<void> => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      const write = handle.write.bind(handle);
      let calls = 0;
      Object.defineProperty(handle, "write", {
        value: async (buffer: Buffer, offset: number, length: number, position: number) => {
          const through = async (count: number): Write => await write(buffer, offset, Math.min(length, count), position);
          const step = writes[calls++];
          return await (Object.isUndefined(step) ? through(length) : step(through));
        }
      });
      return handle;
    });
  };
  const full = Object.assign(new Error("No space left on the disk."), { code: "ENOSPC", syscall: "write" });
  const entriesAsync = async (): Promise<readonly string[]> => (await readdir(repository.folder)).toSorted();

  test("puts a whole new file in the old one's place, with its mode and nothing left beside it or in the git folder", async context => {
    context.skip(process.platform === "win32", "Windows writes in place.");
    const target = path.join(repository.folder, "a.txt");
    await chmod(target, 0o750);
    const before = await stat(target);

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    const after = await stat(target);
    assert.notEqual(after.ino, before.ino);
    assert.deepEqual([await saving.textAsync("a.txt"), after.mode], ["changed\n", before.mode]);
    assert.deepEqual([await entriesAsync(), await saving.leftAsync()], [[".git", "a.txt"], []]);
  });

  test("moves the filled copy from the git folder over the file, and writes nothing in place", async () => {
    saving.copier = new FakeCopier(supervisor.context, true);
    const moved: string[] = [];
    vi.mocked(rename).mockImplementationOnce(async (copy, target) => {
      moved.push(path.basename(path.resolve(String(copy), "..", "..")), path.basename(String(target)), await readFile(copy, "utf8"));
      assert.deepEqual([await entriesAsync(), (await saving.leftAsync()).length], [[".git", "a.txt"], 1]);
    });

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    assert.deepEqual(moved, [path.basename(repository.gitFolder), "a.txt", "changed\n"]);
    assert.deepEqual([await saving.leftAsync(), await saving.textAsync("a.txt")], [[], "a\n"]);
  });

  test("writes a file with more than one hard link in place, so every name has the new text", async () => {
    saving.copier = new FakeCopier(supervisor.context, true, () => assert.fail("The file was copied."));
    await link(path.join(repository.folder, "a.txt"), path.join(repository.folder, "other.txt"));

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await saving.textAsync("other.txt"), await saving.keptAsync()], ["changed\n", "changed\n", []]);
  });

  test("writes in place when the copy isn't made, can't be opened or moved, or has another mode", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const target = path.join(repository.folder, "a.txt");
    const { ino } = await stat(target);
    const refused = Object.assign(new Error("The system refused."), { code: "EACCES", syscall: "rename" });
    const refuse = (): void => void vi.mocked(rename).mockRejectedValueOnce(refused);
    const otherMode = (): void => void vi.mocked(open).mockImplementationOnce(realOpen).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      const read = await handle.stat({ bigint: true });
      Object.defineProperty(handle, "stat", { value: async () => Object.assign(read, { mode: read.mode ^ 1n }) });
      return handle;
    });
    const noOpen = (): void => void vi.mocked(open).mockImplementationOnce(realOpen).mockRejectedValueOnce(refused);

    let text = "a\n";
    for (const [index, arrange] of [(): void => undefined, refuse, otherMode, noOpen].entries()) {
      saving.copier = new FakeCopier(supervisor.context, index > 0);
      arrange();
      const next = `changed ${index}\n`;
      await saving.saveAsync("a.txt", next, text);
      assert.deepEqual([await saving.textAsync("a.txt"), (await stat(target)).ino], [next, ino]);
      assert.deepEqual([await entriesAsync(), await saving.keptAsync()], [[".git", "a.txt"], []], next);
      text = next;
    }
  });

  test("refuses the save without writing to the file when the disk or the person's share of it is full, or the copy can't be filled", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const failure = (code: string): Error => Object.assign(new Error("No room."), { code, syscall: "write" });
    const filling = (code: string) => (): void => void vi.mocked(open).mockImplementationOnce(async (file, flags) => {
      const handle = await realOpen(file, flags);
      Object.defineProperty(handle, "write", { value: () => Promise.reject(failure(code)) });
      return handle;
    });
    const opening = (code: string) => (): void => void vi.mocked(open).mockRejectedValueOnce(failure(code));
    const copying = (): void => void (saving.copier = new FakeCopier(supervisor.context, true, () => Promise.reject(new SaveFailedException(null))));

    for (const [index, arrange] of [filling("ENOSPC"), filling("EDQUOT"), filling("EIO"), opening("ENOSPC"), opening("EDQUOT"), copying].entries()) {
      saving.copier = new FakeCopier(supervisor.context, true);
      let writes = 0;
      await writeThrough(write => {
        writes++;
        return write(1);
      });
      arrange();

      await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(SaveFailedException), String(index));

      const left = await saving.leftAsync();
      assert.deepEqual([writes, await saving.textAsync("a.txt"), await entriesAsync(), left], [0, "a\n", [".git", "a.txt"], []], String(index));
    }
  });

  test("writes in place a file that got another hard link or mode while it was copied, so it keeps them", async () => {
    const target = path.join(repository.folder, "a.txt");
    const other = path.join(repository.folder, "other.txt");
    const { ino } = await stat(target);
    saving.copier = new FakeCopier(supervisor.context, true, () => link(target, other));
    await saving.saveAsync("a.txt", "changed\n", "a\n");
    assert.deepEqual([await saving.textAsync("a.txt"), await saving.textAsync("other.txt"), (await stat(target)).ino], ["changed\n", "changed\n", ino]);
    await rm(other);
    saving.copier = new FakeCopier(supervisor.context, true, () => chmod(target, 0o600));

    await saving.saveAsync("a.txt", "again\n", "changed\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await saving.leftAsync()], ["again\n", []]);
    if (process.platform !== "win32")
      assert.deepEqual([(await stat(target)).ino, (await stat(target)).mode & 0o777], [ino, 0o600]);
  });

  test("refuses as changed a file another program wrote or removed while it was copied, or before the write in place, leaving it as it is", async () => {
    const target = path.join(repository.folder, "a.txt");
    for (const isCopying of [true, false]) {
      await repository.writeAsync("a.txt", "a\n");
      saving.copier = new FakeCopier(supervisor.context, isCopying, () => writeFile(target, "theirs\n"));
      await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(FileChangedException));
      assert.deepEqual([await saving.textAsync("a.txt"), await entriesAsync(), await saving.keptAsync()], ["theirs\n", [".git", "a.txt"], []]);
    }
    await repository.writeAsync("a.txt", "a\n");
    saving.copier = new FakeCopier(supervisor.context, false, () => rename(target, `${target}.old`));

    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(FileChangedException));
    assert.deepEqual([await entriesAsync(), await saving.textAsync("a.txt.old"), await saving.keptAsync()], [[".git", "a.txt.old"], "a\n", []]);
  });

  test("writes the rest after a short write in place", async () => {
    saving.copier = new FakeCopier(supervisor.context, false);
    await writeThrough(write => write(2), write => write(3));

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), await saving.keptAsync()], ["changed\n", []]);
  });

  test("puts the old text back when a write in place fails midway or takes nothing, and says so", async () => {
    saving.copier = new FakeCopier(supervisor.context, false);
    await repository.writeAsync("a.txt", "old text, longer than what was written\n");

    for (const failing of [() => Promise.reject(full), () => Promise.resolve(new Written(0))]) {
      await writeThrough(write => write(2), failing);
      await assert.rejects(saving.saveAsync("a.txt", "changed\n", "old text, longer than what was written\n"), FileSaving.isRefused(SaveFailedException));
      assert.deepEqual([await saving.textAsync("a.txt"), await saving.keptAsync()], ["old text, longer than what was written\n", []]);
    }
  });

  test("keeps the old text in the git folder, under the file's path, and names it when it can't be put back", async () => {
    saving.copier = new FakeCopier(supervisor.context, false);
    await mkdir(path.join(repository.folder, "docs"));
    await repository.writeAsync("docs/b.txt", "old\n");
    await writeThrough(write => write(2), () => Promise.reject(full), () => Promise.reject(full));

    const failure = await saving.saveAsync("docs/b.txt", "changed\n", "old\n").catch((error: unknown) => error);

    const [kept = ""] = await saving.keptAsync();
    assert.ok(failure instanceof SaveCutShortException && failure.cause === full && failure.message.includes(path.join("docs", "b.txt")));
    assert.deepEqual([await readFile(kept, "utf8"), path.relative(repository.gitFolder, kept).split(path.sep).slice(1)], ["old\n", ["docs", "b.txt"]]);
    assert.equal(await repository.runGitAsync(["status", "--porcelain=v1", "--untracked-files=all"]), "?? docs/b.txt\n");
  });

  test("changes nothing when the old text can't be kept, and saves when the kept text can't be removed after it", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    saving.copier = new FakeCopier(supervisor.context, false);
    vi.mocked(open).mockImplementationOnce(realOpen).mockRejectedValueOnce(full);
    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(SaveFailedException));
    assert.deepEqual([await saving.textAsync("a.txt"), await saving.keptAsync()], ["a\n", []]);
    vi.mocked(rm).mockImplementation(async file => {
      if (String(file).includes("noldova-unfinished-save-"))
        throw Object.assign(new Error("Another program has it open."), { code: "EBUSY" });
    });

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), (await saving.keptAsync()).length], ["changed\n", 1]);
  });

  test("saves in place where the person can write to the working tree but not to the git folder, making nothing there", async context => {
    context.skip(process.platform === "win32", "Windows folders have no read-only mode.");
    cleanUps.add(() => chmod(repository.gitFolder, 0o755));
    const target = path.join(repository.folder, "a.txt");
    const { ino } = await stat(target);
    await chmod(repository.gitFolder, 0o555);
    await assert.rejects(mkdir(path.join(repository.gitFolder, "probe")), { code: "EACCES" });

    await saving.saveAsync("a.txt", "changed\n", "a\n");

    assert.deepEqual([await saving.textAsync("a.txt"), (await stat(target)).ino, await saving.leftAsync()], ["changed\n", ino, []]);
  });

  // Each way in which the old text can't be kept on disk while the file can still be written.
  const unkept: readonly ((copier: FakeCopier) => void)[] = [
    copier => void (copier.isPrivate = false),
    ...["EACCES", "EPERM", "EROFS"].map(code => (copier: FakeCopier): void => {
      vi.spyOn(copier, "makePrivateFolderAsync").mockRejectedValueOnce(Object.assign(new Error("The system refused."), { code, syscall: "mkdir" }));
    })
  ];

  test("holds the old text in memory when the git folder can't keep it, and puts it back when the write fails", async () => {
    for (const arrange of unkept) {
      const copier = new FakeCopier(supervisor.context, false);
      saving.copier = copier;
      await repository.writeAsync("a.txt", "a\n");
      arrange(copier);
      await writeThrough(write => write(2), () => Promise.reject(full));
      await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"), FileSaving.isRefused(SaveFailedException));
      assert.deepEqual([await saving.textAsync("a.txt"), await saving.leftAsync()], ["a\n", []]);
      arrange(copier);

      await saving.saveAsync("a.txt", "changed\n", "a\n");

      assert.deepEqual([await saving.textAsync("a.txt"), await saving.leftAsync()], ["changed\n", []]);
    }
  });

  test("says that the old text is nowhere when it was only in memory and can't be put back", async () => {
    const copier = new FakeCopier(supervisor.context, false);
    copier.isPrivate = false;
    saving.copier = copier;
    await writeThrough(write => write(2), () => Promise.reject(full), () => Promise.reject(full));

    await assert.rejects(saving.saveAsync("a.txt", "changed\n", "a\n"),
      (error: unknown) => error instanceof SaveCutShortException && error.cause === full && error.message === Resources.formatSaveCutShort(null));
    assert.deepEqual(await saving.leftAsync(), []);
  });

  test("leaves a file exactly the access control entries it has: its own, inherited ones, or none where the git folder passes some on", async context => {
    context.skip(process.platform === "win32", "Windows writes in place.");
    cleanUps.add(() => AccessLists.clear(repository.root));
    const shared = path.join(repository.folder, "shared");
    await mkdir(shared);
    AccessLists.passOn(shared);
    AccessLists.passOn(repository.gitFolder);
    const files = ["a.txt", "own.txt", path.join("shared", "inherited.txt")];
    for (const file of files)
      await repository.writeAsync(file, "a\n");
    AccessLists.grant(path.join(repository.folder, "own.txt"));
    const read = (): readonly string[] => files.map(t => AccessLists.read(path.join(repository.folder, t)));
    const before = read();

    for (const file of files)
      await saving.saveAsync(file, "changed\n", "a\n");

    assert.deepEqual([before.map(t => t === ""), read()], [[true, false, false], before]);
    assert.deepEqual([await Promise.all(files.map(t => saving.textAsync(t))), await saving.leftAsync()], [files.map(() => "changed\n"), []]);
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
    const platform = process.platform;
    Object.defineProperty(process, "platform", { value: "win32" });
    cleanUps.add(async () => {
      Object.defineProperty(process, "platform", { value: platform });
    });

    await assert.rejects(saving.saveAsync("a.txt:x", "x\n", "a\n"), FileSaving.isRefused(FileNotSavableException));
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

  test("refuses one of the app's databases before it opens the file", async () => {
    const linked = await LinkedDatabase.createAsync("a\n", cleanUps);
    await linked.linkAsync(repository.folder, "a.txt");
    vi.mocked(open).mockClear();

    await assert.rejects(new SaveFileWriter(saving.copier, linked.databases, "a.txt", "x\n", "a\n").runAsync(saving.folders),
      { name: "FileNotSavableException", message: "The file is one of the app's own databases, so the module doesn't save it. Nothing changed." });
    assert.deepEqual([vi.mocked(open).mock.calls, await linked.textAsync()], [[], "a\n"]);
  });
});
