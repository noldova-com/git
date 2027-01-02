/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";

import { IndexCopy } from "../../src/models/index-copy.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { IndexCopies } from "../../src/services/index-copies.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("IndexCopies", () => {
  let gitFolder: string;
  let copies: IndexCopies;
  let read: (string | null)[];

  beforeEach(async () => {
    gitFolder = await mkdtemp(path.join(tmpdir(), "noldova-git-test-"));
    await writeFile(path.join(gitFolder, "index"), "index");
    copies = new IndexCopies();
    read = [];
  });

  afterEach(async () => {
    vi.mocked(access).mockReset();
    vi.mocked(rm).mockReset();
    vi.mocked(stat).mockReset();
    await rm(gitFolder, { recursive: true, force: true });
  });

  const saveAsync = async (name: string): Promise<string> => {
    const file = path.join(gitFolder, name);
    await writeFile(file, name);
    await copies.saveAsync(gitFolder, new IndexCopy(file, String(await IndexCopies.markAsync(gitFolder))));
    return file;
  };
  const result = (code: number, isTruncated: boolean = false): ProgramResult => new ProgramResult(new ProcessExit(code, null), Buffer.alloc(0), Buffer.alloc(0), isTruncated);
  const readAsync = async (during: (file: string | null) => Promise<ProgramResult> | ProgramResult = () => result(0)): Promise<ProgramResult> =>
    await copies.readAsync(gitFolder, async file => {
      read.push(file);
      return await during(file);
    });

  test("gives git the copy while the index is the one it was made from, and the index itself without a copy or once the index changed or is gone", async () => {
    await readAsync();
    const file = await saveAsync("copy");
    await readAsync();
    await writeFile(path.join(gitFolder, "index"), "changed");
    await readAsync();
    await rm(path.join(gitFolder, "index"));
    await readAsync();

    assert.deepEqual(read, [null, file, null, null]);
  });

  test("tells no index from one that can't be read, which is never known to be the same", async () => {
    const index = path.join(gitFolder, "index");
    const before = await IndexCopies.markAsync(gitFolder);
    await rm(index);
    const gone = await IndexCopies.markAsync(gitFolder);
    const isStillGone = await IndexCopies.isStillAsync(gitFolder, gone);
    await mkdir(index);
    const unread = await IndexCopies.markAsync(gitFolder);

    assert.ok(!Object.isNull(before) && !Object.isNull(gone) && before !== gone);
    assert.deepEqual([isStillGone, unread, await IndexCopies.isStillAsync(gitFolder, unread), await IndexCopies.isStillAsync(gitFolder, gone)], [true, null, false, false]);
  });

  test("marks an index the system can't look up as one that can't be read, not as none", async () => {
    vi.mocked(stat).mockRejectedValueOnce(Object.assign(new Error("EIO"), { code: "EIO", syscall: "stat" }));

    assert.equal(await IndexCopies.markAsync(gitFolder), null);
  });

  test("reads the index itself when the copy is gone or can't be looked for", async () => {
    const file = await saveAsync("copy");
    vi.mocked(access).mockRejectedValueOnce(Object.assign(new Error("held"), { code: "EIO", syscall: "access" }));
    await readAsync();
    await rm(file);
    await readAsync();

    assert.deepEqual(read, [null, null]);
  });

  test("reads the index itself, and drops the copy, after a read with the copy failed or lost it, but keeps the answer of one cut at its limit", async () => {
    const failing = await saveAsync("failing");
    const failed = await readAsync(file => result(Object.isNull(file) ? 0 : 128));
    const lost = await saveAsync("lost");
    await readAsync(async file => {
      if (!Object.isNull(file))
        await rm(file);
      return result(0);
    });
    const cut = await saveAsync("cut");
    await readAsync(() => result(1, true));
    await readAsync();

    assert.deepEqual([read, failed.exit.code, await readdir(gitFolder)], [[failing, null, lost, null, cut, cut], 0, ["cut", "index"]]);
  });

  test.each<[string, boolean, (index: string) => Promise<void>]>([
    ["changes", false, async index => await writeFile(index, "changed")],
    ["changes, for an answer cut at its limit", true, async index => await writeFile(index, "changed")],
    ["is gone", false, async index => await rm(index)]
  ])("reads the index itself, and drops the copy, when the index %s during a read with the copy", async (_, isTruncated, changeAsync) => {
    const file = await saveAsync("copy");
    const again = result(0);
    const answer = await readAsync(async t => {
      if (Object.isNull(t))
        return again;
      await changeAsync(path.join(gitFolder, "index"));
      return result(isTruncated ? 1 : 0, isTruncated);
    });

    assert.deepEqual([read, answer === again, (await readdir(gitFolder)).includes("copy")], [[file, null], true, false]);
  });

  test("keeps a newer copy that came while a read lost the one before", async () => {
    const before = await saveAsync("before");
    let after = "";
    await readAsync(async file => {
      if (file === before)
        after = await saveAsync("after");
      return result(0);
    });
    await readAsync();

    assert.deepEqual([read, await readdir(gitFolder)], [[before, null, after], ["after", "index"]]);
  });

  test("removes the copy with its worktree, and forgets one the system holds", async () => {
    await saveAsync("copy");
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("held"), { code: "EBUSY", syscall: "unlink" }));
    await copies.removeAsync(gitFolder);
    await copies.removeAsync(gitFolder);
    await readAsync();
    const held = await readdir(gitFolder);
    await saveAsync("copy");
    await copies.removeAsync(gitFolder);

    assert.deepEqual([read, held, await readdir(gitFolder)], [[null], ["copy", "index"], ["index"]]);
  });
});
