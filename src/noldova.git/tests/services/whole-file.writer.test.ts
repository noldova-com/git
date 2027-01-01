/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, type FileHandle, link, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { SaveCutShortException } from "../../src/exceptions/save-cut-short.exception.ts";
import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { WholeFileWriter } from "../../src/services/whole-file.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { FakeCopier } from "../fixtures/fake-copier.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("WholeFileWriter", () => {
  const cleanUps: CleanUps = new CleanUps();
  const full = Object.assign(new Error("No space left on the disk."), { code: "ENOSPC", syscall: "write" });
  let folders: RepositoryFolders;
  let target: string;
  let handle: FileHandle;

  const writeAsync = async (isCopying: boolean, copiedAsync?: () => Promise<void>): Promise<void> => {
    const writer = new WholeFileWriter(new FakeCopier(new MissingProgram(), isCopying, copiedAsync));
    await writer.writeAsync(folders, handle, target, await handle.stat({ bigint: true }), Buffer.from("old\n"), Buffer.from("changed\n"));
  };
  const failWrites = (failures: number): void => {
    const write = handle.write.bind(handle);
    let writes = 0;
    Object.defineProperty(handle, "write", {
      value: async (bytes: Buffer, offset: number, length: number, position: number) => {
        writes++;
        if (writes > 1 && writes <= failures + 1)
          throw full;
        return await write(bytes, offset, writes === 1 ? 2 : length, position);
      }
    });
  };
  const changeCopyAsync = async (name: "stat" | "write", value: () => Promise<unknown>): Promise<void> => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(open).mockImplementationOnce(async (file, flags) => Object.defineProperty(await realOpen(file, flags), name, { value }));
  };
  const leftAsync = (): Promise<readonly string[]> => readdir(folders.gitFolder);

  beforeEach(async () => {
    const top = await realpath(await mkdtemp(path.join(tmpdir(), "git-whole-file-")));
    cleanUps.add(() => rm(top, { recursive: true, force: true }));
    cleanUps.add(() => void vi.mocked(rename).mockReset());
    cleanUps.add(() => void vi.mocked(open).mockReset());
    folders = new RepositoryFolders(top, path.join(top, ".git"), path.join(top, ".git"));
    await mkdir(folders.gitFolder);
    target = path.join(top, "a.txt");
    await writeFile(target, "old\n");
    handle = await open(target, "r+");
    cleanUps.add(() => handle.close());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("moves a copy with the new content over the file, touching the file itself in no other way", async () => {
    const moved: string[] = [];
    vi.mocked(rename).mockImplementationOnce(async (copy, over) => void moved.push(String(over), await readFile(copy, "utf8")));

    await writeAsync(true);

    assert.deepEqual([moved, await readFile(target, "utf8"), await leftAsync()], [[target, "changed\n"], "old\n", []]);
  });

  test("writes in place where the system makes no copy, or the copy can't be moved, and leaves nothing kept", async () => {
    await writeAsync(false);
    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["changed\n", []]);
    await writeFile(target, "old\n");
    vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error("Another disk."), { code: "EXDEV", syscall: "rename" }));

    await writeAsync(true);

    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["changed\n", []]);
  });

  test("makes no copy of a file with another hard link, so both names have the new content", async () => {
    const other = path.join(folders.top, "other.txt");
    await link(target, other);

    await writeAsync(true, () => assert.fail("The file was copied."));

    assert.deepEqual([await readFile(target, "utf8"), await readFile(other, "utf8")], ["changed\n", "changed\n"]);
  });

  test("writes in place a file that got another hard link since it was read, or whose copy has another owner", async () => {
    const other = path.join(folders.top, "other.txt");
    await writeAsync(true, () => link(target, other));
    assert.deepEqual([await readFile(target, "utf8"), await readFile(other, "utf8")], ["changed\n", "changed\n"]);
    await rm(other);
    await writeFile(target, "old\n");
    const read = await handle.stat({ bigint: true });
    await changeCopyAsync("stat", () => Promise.resolve({ uid: read.uid + 1n, gid: read.gid, mode: read.mode }));

    await writeAsync(true);

    assert.deepEqual([await readFile(target, "utf8"), (await handle.stat({ bigint: true })).size, await leftAsync()], ["changed\n", 8n, []]);
  });

  test("refuses the save, with the file untouched, when the disk is full while it copies or the copy can't be filled", async () => {
    await assert.rejects(writeAsync(true, () => Promise.reject(full)), t => t instanceof SaveFailedException && t.cause === full);
    const broken = Object.assign(new Error("The disk failed."), { code: "EIO", syscall: "write" });
    await changeCopyAsync("write", () => Promise.reject(broken));

    await assert.rejects(writeAsync(true), t => t instanceof SaveFailedException && t.cause === broken);

    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["old\n", []]);
  });

  test("refuses a file another program wrote since it was read, leaving its content and nothing kept", async () => {
    for (const isCopying of [true, false]) {
      await writeFile(target, "old\n");
      await assert.rejects(writeAsync(isCopying, () => writeFile(target, "written by another\n")), t => t instanceof FileChangedException);

      assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["written by another\n", []]);
    }
  });

  test("refuses a file another program wrote with as many bytes, whose time it put back", async () => {
    for (const isCopying of [true, false]) {
      await writeFile(target, "old\n");
      await utimes(target, 1_700_000_000, 1_700_000_000);
      await assert.rejects(writeAsync(isCopying, async () => {
        await writeFile(target, "new\n");
        await utimes(target, 1_700_000_000, 1_700_000_000);
      }), t => t instanceof FileChangedException);

      assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["new\n", []]);
    }
  });

  test("refuses a write in place of a file whose mode changed since it was last looked at", async () => {
    const writer = new WholeFileWriter(new FakeCopier(new MissingProgram(), false));

    await assert.rejects(writer.writeAsync(folders, handle, target, await handle.stat({ bigint: true }), Buffer.from("old\n"), Buffer.from("changed\n"), () => chmod(target, 0o400)),
      t => t instanceof FileChangedException);
    // A read-only file can't be removed on Windows.
    await chmod(target, 0o600);

    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["old\n", []]);
  });

  test("refuses a file that is gone by the time it would be replaced", async () => {
    await assert.rejects(writeAsync(true, () => rm(target)), t => t instanceof FileChangedException);

    assert.deepEqual(await leftAsync(), []);
  });

  test("refuses a file that can't be read again right before it would be replaced", async () => {
    await assert.rejects(writeAsync(true, () => {
      vi.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error("EIO"), { code: "EIO", syscall: "read" }));
      return Promise.resolve();
    }), t => t instanceof FileChangedException);

    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["old\n", []]);
  });

  test("puts the old content back when a write in place stops midway, and says the save failed", async () => {
    failWrites(1);

    await assert.rejects(writeAsync(false), t => t instanceof SaveFailedException && t.cause === full);

    assert.deepEqual([await readFile(target, "utf8"), await leftAsync()], ["old\n", []]);
  });

  test("names where the old content is kept when it can't be put back either", async () => {
    failWrites(2);

    const failure = await writeAsync(false).catch((error: unknown) => error);

    const [folder = ""] = await leftAsync();
    const kept = path.join(folders.gitFolder, folder, "a.txt");
    assert.ok(failure instanceof SaveCutShortException && failure.cause === full && failure.message.includes(kept));
    assert.deepEqual([await readFile(target, "utf8"), await readFile(kept, "utf8")], ["chd\n", "old\n"]);
  });
});
