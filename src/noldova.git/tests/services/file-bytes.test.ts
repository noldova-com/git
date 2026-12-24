/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { type FileHandle, mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { FileNotSavableException } from "../../src/exceptions/file-not-savable.exception.ts";
import { FileBytes } from "../../src/services/file-bytes.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

describe("FileBytes", () => {
  const cleanUps: CleanUps = new CleanUps();
  let file: string;
  let handle: FileHandle;

  beforeEach(async () => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "git-file-bytes-")));
    cleanUps.add(() => rm(folder, { recursive: true, force: true }));
    file = path.join(folder, "a.txt");
    await writeFile(file, "old text\n");
    handle = await open(file, "r+");
    cleanUps.add(() => handle.close());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("makes the bytes the whole content, whether the file was longer, shorter or is left empty", async () => {
    for (const text of ["new\n", "a text longer than the old one\n", ""]) {
      await FileBytes.writeAsync(handle, Buffer.from(text));

      assert.equal(await readFile(file, "utf8"), text);
    }
  });

  test("writes the rest after the system took only a part, and puts it on the disk last", async () => {
    const steps: string[] = [];
    const write = handle.write.bind(handle);
    Object.defineProperty(handle, "write", {
      value: async (bytes: Buffer, offset: number, length: number, position: number) => {
        steps.push(`write ${offset} at ${position}`);
        return await write(bytes, offset, Math.min(length, 3), position);
      }
    });
    const [truncate, sync] = [handle.truncate.bind(handle), handle.sync.bind(handle)];
    vi.spyOn(handle, "truncate").mockImplementation(async length => {
      steps.push(`truncate to ${length}`);
      await truncate(length);
    });
    vi.spyOn(handle, "sync").mockImplementation(async () => {
      steps.push("sync");
      await sync();
    });

    await FileBytes.writeAsync(handle, Buffer.from("changed"));

    assert.deepEqual([steps, await readFile(file, "utf8")], [["write 0 at 0", "write 3 at 3", "write 6 at 6", "truncate to 7", "sync"], "changed"]);
  });

  test("refuses a file that takes nothing more, instead of trying forever", async () => {
    let writes = 0;
    Object.defineProperty(handle, "write", {
      value: () => {
        writes++;
        return Promise.resolve({ bytesWritten: 0 });
      }
    });

    await assert.rejects(FileBytes.writeAsync(handle, Buffer.from("new\n")), t => t instanceof FileNotSavableException);

    assert.deepEqual([writes, await readFile(file, "utf8")], [1, "old text\n"]);
  });
});
