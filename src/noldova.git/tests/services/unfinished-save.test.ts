/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, open, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { UnfinishedSave } from "../../src/services/unfinished-save.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { FakeCopier } from "../fixtures/fake-copier.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("UnfinishedSave", () => {
  const cleanUps: CleanUps = new CleanUps();
  let copier: FakeCopier;
  let folders: RepositoryFolders;
  let target: string;

  const keepAsync = (): Promise<UnfinishedSave> => UnfinishedSave.keepAsync(copier, folders, target, Buffer.from("abc"), Buffer.alloc(0));
  const refusal = (code: string): Error => Object.assign(new Error("The system refused."), { code, syscall: "open" });

  beforeEach(async () => {
    const top = await realpath(await mkdtemp(path.join(tmpdir(), "git-unfinished-save-")));
    cleanUps.add(() => rm(top, { recursive: true, force: true }));
    cleanUps.add(() => {
      vi.mocked(open).mockReset();
      vi.mocked(rm).mockReset();
    });
    copier = new FakeCopier(new MissingProgram(), false);
    folders = new RepositoryFolders(top, path.join(top, ".git"), path.join(top, ".git"));
    target = path.join(top, "docs", "b.txt");
    await mkdir(folders.gitFolder);
    await mkdir(path.dirname(target));
    await writeFile(target, "abc");
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("keeps the old content under the file's path, in a folder of the git folder named by the new and the old content, and leaves the file", async () => {
    const kept = await keepAsync();

    const [folder = "", ...rest] = path.relative(folders.gitFolder, kept.file ?? "").split(path.sep);
    const start = `noldova-unfinished-save-e3b0c44298fc1c14-ba7816bf8f01cfea-${process.pid}-${UnfinishedSave.session}-`;
    assert.ok(folder.startsWith(start), folder);
    assert.deepEqual([rest, await readFile(kept.file ?? "", "utf8"), await readFile(target, "utf8")], [["docs", "b.txt"], "abc", "abc"]);
  });

  test("lets nobody else read what it keeps", async context => {
    context.skip(process.platform === "win32", "Windows has no private mode.");
    const { file } = await keepAsync();

    assert.equal((await stat(file ?? "")).mode & 0o777, 0o600);
  });

  test("gives each save a name of its own, with this process and this run in it", () => {
    const names = [UnfinishedSave.nameOf("start-", "one", "two"), UnfinishedSave.nameOf("start-", "one", "two")];

    assert.equal(new Set(names).size, 2);
    for (const name of names)
      assert.match(name, new RegExp(`^start-one-two-${process.pid}-${UnfinishedSave.session}-[0-9a-f]{8}$`, "u"));
    assert.match(UnfinishedSave.nameOf("start-"), new RegExp(`^start-${process.pid}-${UnfinishedSave.session}-[0-9a-f]{8}$`, "u"));
  });

  test("removes the whole folder, and lets the save go on when that fails", async () => {
    const [first, second] = [await keepAsync(), await keepAsync()];

    await first.removeAsync();
    assert.equal((await readdir(folders.gitFolder)).length, 1);
    vi.mocked(rm).mockRejectedValueOnce(refusal("EBUSY"));
    await second.removeAsync();

    assert.equal(await readFile(second.file ?? "", "utf8"), "abc");
  });

  test("keeps nothing, and lets the file be saved, where the git folder can't be written or others could read what it holds", async () => {
    copier.isPrivate = false;
    const unkept = [await keepAsync()];
    copier.isPrivate = true;
    for (const code of ["EACCES", "EPERM", "EROFS", "ENOENT"]) {
      vi.mocked(open).mockRejectedValueOnce(refusal(code));
      unkept.push(await keepAsync());
    }

    assert.deepEqual([unkept.map(t => t.file), await readdir(folders.gitFolder)], [[null, null, null, null, null], []]);
  });

  test("refuses the save when the old content can't be written whole, leaving no part of it", async () => {
    const { open: realOpen } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(open).mockImplementationOnce(async (file, flags, mode) => {
      const handle = await realOpen(file, flags, mode);
      Object.defineProperty(handle, "write", { value: () => Promise.reject(refusal("ENOSPC")) });
      return handle;
    });

    await assert.rejects(keepAsync(), t => t instanceof SaveFailedException && t.message.includes("full"));

    assert.deepEqual(await readdir(folders.gitFolder), []);
  });
});
