/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { type NotificationPost, NotificationSeverity } from "@noldova/desktop.protocol";

import { ContentMark } from "../../src/models/content-mark.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { Resources } from "../../src/resources.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { UnfinishedSave } from "../../src/services/unfinished-save.ts";
import { UnfinishedSaves } from "../../src/services/unfinished-saves.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("UnfinishedSaves", () => {
  const copier: FileCopier = new FileCopier({ startProcessAsync: () => Promise.reject(new Error("There is no such program.")) }, process.platform);
  const cleanUps: CleanUps = new CleanUps();
  let folders: RepositoryFolders;
  let root: string;
  let file: string;
  let posts: NotificationPost[];
  let saves: UnfinishedSaves;

  beforeEach(async () => {
    const top = await realpath(await mkdtemp(path.join(tmpdir(), "git-unfinished-")));
    cleanUps.add(() => rm(top, { recursive: true, force: true }));
    folders = new RepositoryFolders(top, path.join(top, ".git"), path.join(top, ".git"));
    root = folders.gitFolder;
    file = path.join(top, "docs", "b.txt");
    await mkdir(path.dirname(file));
    await mkdir(root);
    await writeFile(file, "new");
    posts = [];
    saves = new UnfinishedSaves(t => void posts.push(t), copier, "another run");
    cleanUps.add(() => void vi.mocked(readdir).mockReset());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const keepAsync = (): Promise<UnfinishedSave> => UnfinishedSave.keepAsync(folders, file, Buffer.from("old text\n"), Buffer.from("new text\n"));

  test("says which file was cut short and where its old content is, once in a run, and leaves the content there", async () => {
    const { file: kept } = await keepAsync();

    await saves.tellAsync(folders);
    await saves.tellAsync(folders);

    const text = Resources.formatSaveFoundCutShort(path.join("docs", "b.txt"), kept);
    assert.deepEqual(posts.map(t => [t.kind.toString(), t.key, t.title, t.text, t.severity]),
      [["git.actionWarning", path.dirname(path.dirname(kept)), "A file save was cut short", text, NotificationSeverity.Warning]]);
    assert.equal(await readFile(kept, "utf8"), "old text\n");
  });

  test("says it too when the file is gone or is now a folder", async () => {
    await keepAsync();
    await rm(file);
    await saves.tellAsync(folders);
    await mkdir(file);

    await new UnfinishedSaves(t => void posts.push(t), copier, "another run").tellAsync(folders);

    assert.equal(posts.length, 2);
  });

  test("removes the old content without a word when the file holds its new or its old text whole", async () => {
    for (const text of ["new text\n", "old text\n"]) {
      await keepAsync();
      await writeFile(file, text);

      await saves.tellAsync(folders);

      assert.deepEqual([posts, await readdir(root)], [[], []], text);
    }
  });

  test("removes what a save kept only in part before it wrote to the file", async () => {
    const { file: partial } = await keepAsync();
    await writeFile(partial, "old");
    await writeFile(file, "old text\n");

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readdir(root)], [[], []]);
  });

  test("leaves old content the person has changed, saying nothing", async () => {
    const { file: kept } = await keepAsync();
    await writeFile(kept, "theirs\n");

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readFile(kept, "utf8")], [[], "theirs\n"]);
  });

  test("removes the folder of old content the person has deleted", async () => {
    const { file: deleted } = await keepAsync();
    await rm(deleted);

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readdir(root)], [[], []]);
  });

  test("removes a copy an earlier run left without a word, and leaves one of its own run", async () => {
    const [left, own] = ["noldova-save-copy-00000001-00000000", "noldova-save-copy-00000002-00000000"];
    for (const name of [left, own]) {
      await mkdir(path.join(root, name));
      await writeFile(path.join(root, name, "b.txt"), "new te");
    }

    await new UnfinishedSaves(t => void posts.push(t), copier, "00000002").tellAsync(folders);

    assert.deepEqual([posts, await readdir(root), await readFile(file, "utf8")], [[], [own], "new"]);
  });

  test("keeps each save's old content in a private folder of its own, directly in the git folder, so nobody's save needs another's folder", async () => {
    const before = (await stat(root)).mode;

    const folder = path.dirname(path.dirname((await keepAsync()).file));

    assert.deepEqual([path.dirname(folder), (await stat(root)).mode], [root, before]);
    if (process.platform !== "win32")
      assert.equal((await stat(folder)).mode & 0o777, 0o700);
  });

  test("leaves the saves of its own run, and anything else in the folder, alone", async () => {
    await keepAsync();
    await writeFile(path.join(root, "notes.txt"), "mine");

    await new UnfinishedSaves(t => void posts.push(t), copier, UnfinishedSave.session).tellAsync(folders);

    assert.deepEqual([posts, (await readdir(root)).length], [[], 2]);
  });

  test("does nothing when nothing was kept or the git folder or the content can't be read, and passes on any other failure", async () => {
    await saves.tellAsync(folders);
    await keepAsync();
    const { readdir: realReaddir } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const names = await realReaddir(root);
    const refused = Object.assign(new Error("The system refused."), { code: "EACCES", syscall: "scandir" });
    const broken = new Error("Broken.");
    const failSecond = (error: Error): void => {
      vi.mocked(readdir).mockImplementationOnce(realReaddir).mockRejectedValueOnce(error);
    };
    vi.mocked(readdir).mockRejectedValueOnce(refused);
    await saves.tellAsync(folders);
    failSecond(refused);
    await saves.tellAsync(folders);
    failSecond(broken);
    await assert.rejects(saves.tellAsync(folders), broken);
    vi.mocked(readdir).mockRejectedValueOnce(broken);
    await assert.rejects(saves.tellAsync(folders), broken);

    assert.deepEqual([posts, await realReaddir(root)], [[], names]);
  });

  test("passes on a failure to compare the file that isn't the system's", async () => {
    await keepAsync();
    const broken = new Error("Broken.");
    const compare = vi.spyOn(ContentMark, "ofFileAsync").mockRejectedValueOnce(broken);
    cleanUps.add(() => compare.mockRestore());

    await assert.rejects(saves.tellAsync(folders), broken);
  });

  test("follows no link at the file's path", async context => {
    context.skip(process.platform === "win32", "Windows needs a right to make links.");
    await keepAsync();
    await rm(file);
    await writeFile(path.join(folders.top, "whole.txt"), "new text\n");
    await symlink(path.join(folders.top, "whole.txt"), file);

    await saves.tellAsync(folders);

    assert.equal(posts.length, 1);
  });
});
