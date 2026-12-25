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
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { UnfinishedSave } from "../../src/services/unfinished-save.ts";
import { UnfinishedSaves } from "../../src/services/unfinished-saves.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("UnfinishedSaves", () => {
  const copier: FileCopier = new FileCopier(new MissingProgram(), "linux");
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
    saves = new UnfinishedSaves(t => void posts.push(t), copier, "another run", AppDatabases.none);
    cleanUps.add(() => void vi.mocked(readdir).mockReset());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  // The path of the kept content.
  const keepAsync = async (): Promise<string> =>
    (await UnfinishedSave.keepAsync(copier, folders, file, Buffer.from("old text\n"), Buffer.from("new text\n"))).file ?? assert.fail("Nothing was kept.");

  test("says which file was cut short and where its old content is, once in a run, and leaves the content there", async () => {
    const kept = await keepAsync();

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

    await new UnfinishedSaves(t => void posts.push(t), copier, "another run", AppDatabases.none).tellAsync(folders);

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

  test("leaves what a save kept only in part before it wrote to the file, as it isn't exactly the old content, saying nothing", async () => {
    const partial = await keepAsync();
    await writeFile(partial, "old");
    await writeFile(file, "old text\n");

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readFile(partial, "utf8")], [[], "old"]);
  });

  test("leaves old content the person has changed, saying nothing", async () => {
    const kept = await keepAsync();
    await writeFile(kept, "theirs\n");

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readFile(kept, "utf8")], [[], "theirs\n"]);
  });

  test("leaves old content the person has changed, saying nothing, also once the file holds its new or its old text whole", async () => {
    const changed: readonly string[] = ["theirs\n", "old text\nand theirs\n", "old"];
    const kept: string[] = [];
    for (const text of changed) {
      const copy = await keepAsync();
      await writeFile(copy, text);
      kept.push(copy);
    }

    for (const text of ["new text\n", "old text\n"]) {
      await writeFile(file, text);
      await saves.tellAsync(folders);

      assert.deepEqual([posts, await Promise.all(kept.map(t => readFile(t, "utf8")))], [[], changed], text);
    }
  });

  test("leaves a file the person put beside the old content, and the old content with it, saying nothing once the file is whole", async () => {
    const kept = await keepAsync();
    await writeFile(`${kept}.mine`, "theirs\n");
    await writeFile(file, "new text\n");

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readFile(kept, "utf8"), await readFile(`${kept}.mine`, "utf8")], [[], "old text\n", "theirs\n"]);
  });

  test("removes the folder of old content the person has deleted", async () => {
    const deleted = await keepAsync();
    await rm(deleted);

    await saves.tellAsync(folders);

    assert.deepEqual([posts, await readdir(root)], [[], []]);
  });

  test("removes a copy an earlier run left without a word, and leaves one of its own run", async () => {
    const [left = "", own = ""] = ["00000001", "00000002"].map(t => path.join(root, `noldova-save-copy-${process.pid}-${t}-00000000`));
    for (const name of [left, own]) {
      await mkdir(name);
      await writeFile(path.join(name, "b.txt"), "new te");
    }

    await new UnfinishedSaves(t => void posts.push(t), copier, "00000002", AppDatabases.none).tellAsync(folders);

    assert.deepEqual([posts, await readdir(root), await readFile(file, "utf8")], [[], [path.basename(own)], "new"]);
  });

  const folderOf = (processId: number): string => {
    const marks = ["new text\n", "old text\n"].map(t => ContentMark.ofBytes(Buffer.from(t)));
    return path.join(root, `noldova-unfinished-save-${marks.join("-")}-${processId}-00000001-00000000`);
  };

  test("leaves the folders of another app that still runs, empty or with the file not yet written, and takes them up once it has ended", async () => {
    // No system gives a process an id this high.
    const ended = 2_147_483_645;
    const copyOf = (processId: number): string => path.join(root, `noldova-save-copy-${processId}-00000001-00000000`);
    await writeFile(file, "old text\n");
    for (const processId of [process.ppid, ended])
      await Promise.all([mkdir(copyOf(processId)), mkdir(folderOf(processId))]);

    await saves.tellAsync(folders);
    const whileEmpty = await readdir(root);
    await mkdir(path.join(folderOf(process.ppid), "docs"));
    await writeFile(path.join(folderOf(process.ppid), "docs", "b.txt"), "old text\n");
    await saves.tellAsync(folders);
    await writeFile(file, "new");
    await saves.tellAsync(folders);

    const running = [copyOf(process.ppid), folderOf(process.ppid)].map(t => path.basename(t));
    assert.deepEqual([posts, whileEmpty.toSorted(), (await readdir(root)).toSorted()], [[], running, running]);
  });

  test("takes another person's app, which the system won't let it signal, as one that still runs", async () => {
    await mkdir(folderOf(process.ppid));
    const kill = vi.spyOn(process, "kill").mockImplementationOnce(() => {
      throw Object.assign(new Error("Not permitted."), { code: "EPERM" });
    });
    cleanUps.add(() => kill.mockRestore());

    await saves.tellAsync(folders);

    assert.deepEqual([kill.mock.calls, await readdir(root)], [[[process.ppid, 0]], [path.basename(folderOf(process.ppid))]]);
  });

  test("keeps each save's old content in a private folder of its own, directly in the git folder, so nobody's save needs another's folder", async () => {
    const before = (await stat(root)).mode;

    const folder = path.dirname(path.dirname(await keepAsync()));

    assert.deepEqual([path.dirname(folder), (await stat(root)).mode], [root, before]);
    if (process.platform !== "win32")
      assert.equal((await stat(folder)).mode & 0o777, 0o700);
  });

  test("leaves the saves of its own run, and anything else in the folder, alone", async () => {
    await keepAsync();
    await writeFile(path.join(root, "notes.txt"), "mine");

    await new UnfinishedSaves(t => void posts.push(t), copier, UnfinishedSave.session, AppDatabases.none).tellAsync(folders);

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

  test("doesn't read one of the app's databases to tell whether a save was cut short", async () => {
    await keepAsync();
    const linked = await LinkedDatabase.createAsync("new text\n", cleanUps);
    await linked.linkAsync(file);

    await new UnfinishedSaves(t => void posts.push(t), copier, "another run", linked.databases).tellAsync(folders);
    const told = posts.length;
    await saves.tellAsync(folders);

    assert.deepEqual([told, posts.length, await readdir(root)], [1, 1, []]);
  });
});
