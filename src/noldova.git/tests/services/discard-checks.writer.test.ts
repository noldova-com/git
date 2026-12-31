/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chmod, mkdir, rename, rm, symlink } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, type GitJournalEntry, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { DiscardNameException } from "../../src/exceptions/discard-name.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { StepLog } from "../../src/models/step-log.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

// A repository whose index holds a file `notes`, a folder `docs` with `docs/a.txt`, and `a.txt` and `b.txt`.
class CheckedFolder {
  private readonly repository: RepositoryFixture;
  private readonly folders: RepositoryFolders;
  private readonly statuses: StatusReader;
  private readonly writes: WriteRunner;
  private readonly journal: Journal = new Journal();

  public readonly runner: ScriptedRunnerFixture;
  public readonly checkpoints: FakeCheckpoints = new FakeCheckpoints();

  private constructor(repository: RepositoryFixture, runner: ScriptedRunnerFixture, statuses: StatusReader, folders: RepositoryFolders, supervisor: DesktopFixture) {
    this.repository = repository;
    this.runner = runner;
    this.statuses = statuses;
    this.folders = folders;
    this.writes = new WriteRunner(statuses, new RefSnapshotReader(runner, supervisor.context), this.journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
  }

  public static async createAsync(repository: RepositoryFixture, supervisor: DesktopFixture): Promise<CheckedFolder> {
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    return new CheckedFolder(repository, runner, new StatusReader(runner, AppDatabases.none), folders, supervisor);
  }

  public get entry(): GitJournalEntry | undefined {
    return this.journal.read(this.folders.commonGitFolder).entries.at(-1);
  }

  public pathOf(file: string): string {
    return path.join(this.repository.folder, ...file.split("/"));
  }

  public async writeAsync(file: string, text: string): Promise<void> {
    await mkdir(path.dirname(this.pathOf(file)), { recursive: true });
    writeFileSync(this.pathOf(file), text);
  }

  public write(file: string, text: string): void {
    writeFileSync(this.pathOf(file), text);
  }

  public read(file: string): string | null {
    return existsSync(this.pathOf(file)) ? readFileSync(this.pathOf(file), "utf8") : null;
  }

  public async statusAsync(): Promise<string> {
    return await this.repository.runGitAsync(["status", "--porcelain=v1", "--untracked-files=all", "--ignored"]);
  }

  // Discards the paths, or every change without one, and returns the message of its refusal, or the name of one for its name, or null once it is done.
  public async discardAsync(paths: readonly string[], captures: boolean = false): Promise<string | null> {
    const store = new CheckpointStore(() => captures ? this.checkpoints : null);
    const write = new DiscardWriter(this.runner, paths, store, new StepLog(() => 0, () => undefined), paths.length === 0);
    try {
      await this.writes.runAsync(this.folders, (await this.statuses.readAsync(this.folders)).fingerprint, write, null);
      return null;
    } catch (error) {
      if (error instanceof DiscardNameException)
        return error.name;
      if (error instanceof GitFailureException && error.code === FailureCode.Refused)
        return error.message;
      throw error;
    }
  }
}

describe("DiscardWriter, checking again right before it changes files", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let folder: CheckedFolder;
  const cleanUps: CleanUps = new CleanUps();
  const noRoom = (file: string, blocker: string): string =>
    `${file} can't be put back while ${blocker} is in its place. Nothing was changed. Move ${blocker} somewhere else first.`;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    await template.writeAsync(".gitignore", "*.log\n");
    await template.writeAsync("notes", "notes\n");
    await template.writeAsync("b.txt", "b\n");
    await mkdir(path.join(template.folder, "docs"));
    await template.writeAsync("docs/a.txt", "docs\n");
    await template.runGitAsync(["add", "--all"]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Files"]);
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    // The copied files are other files to git than the index says, so the first status would refresh the index, which moves the next one's fingerprint.
    await repository.runGitAsync(["update-index", "--refresh"]);
    const supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    folder = await CheckedFolder.createAsync(repository, supervisor);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test.each([
    ["a new file", ["notes/new.txt"], "notes/new.txt"],
    ["an ignored file", ["notes/kept.log"], "notes/kept.log"],
    ["a file some folders down", ["notes/one/two/new.txt"], "notes/one/two/new.txt"],
    ["a file whose name reads as if it weren't UTF-8", ["notes/a\ufffdb.txt"], "notes/a\ufffdb.txt"]
  ])("refuses to put a file back where a folder with %s took its place, before anything changes", async (_case, files, blocker) => {
    await rm(folder.pathOf("notes"));
    for (const file of files)
      await folder.writeAsync(file, "work\n");
    await folder.writeAsync("a.txt", "edited\n");
    const before = await folder.statusAsync();

    assert.equal(await folder.discardAsync(["a.txt", "notes"]), noRoom("notes", blocker));

    assert.deepEqual([files.map(t => folder.read(t)), folder.read("a.txt"), await folder.statusAsync(), folder.entry], [files.map(() => "work\n"), "edited\n", before, undefined]);
  });

  test("refuses to put a file back where another repository took its place", async () => {
    await rm(folder.pathOf("notes"));
    await repository.runGitAsync(["init", "--quiet", "notes"]);

    assert.match(String(await folder.discardAsync(["notes"])), /^notes can't be put back while notes\/.git\/.+ is in its place/v);

    assert.ok(existsSync(folder.pathOf("notes/.git/HEAD")));
  });

  test.skipIf(process.platform === "win32")("refuses to put a file back where a folder it can't read took its place (not on Windows, which has no such mode)", async () => {
    await rm(folder.pathOf("notes"));
    await folder.writeAsync("notes/closed/new.txt", "work\n");
    await chmod(folder.pathOf("notes/closed"), 0);
    cleanUps.add(() => chmod(folder.pathOf("notes/closed"), 0o755));

    assert.equal(await folder.discardAsync(["notes"]), noRoom("notes", "notes/closed"));
  });

  test.each([["a new file", "docs", "docs"], ["an ignored file", "docs.log", "docs.log"]])("refuses to put a folder's file back where %s took the folder's place", async (_case, name, blocker) => {
    await repository.runGitAsync(["mv", "docs", "docs.moved"]);
    await repository.runGitAsync(["mv", "docs.moved", name]);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Folder"]);
    await rename(folder.pathOf(name), path.join(repository.root, "moved"));
    await folder.writeAsync(name, "work\n");

    assert.equal(await folder.discardAsync([`${name}/a.txt`]), noRoom(`${name}/a.txt`, blocker));

    assert.deepEqual([folder.read(name), folder.entry], ["work\n", undefined]);
  });

  test("refuses to put a folder's file back through a link that took the folder's place", async () => {
    await rename(folder.pathOf("docs"), folder.pathOf("moved"));
    await symlink(folder.pathOf("moved"), folder.pathOf("docs"), "junction");
    // Git follows a Windows junction as a folder, so there only an edit makes the file a change.
    await folder.writeAsync("moved/a.txt", "work\n");

    assert.equal(await folder.discardAsync(["docs/a.txt"]), noRoom("docs/a.txt", "docs"));

    assert.equal(folder.read("docs/a.txt"), "work\n");
  });

  test.each([["by their paths", ["notes", "notes/new.txt", "docs", "docs/a.txt"]], ["with every change", []]])(
    "puts a file and a folder back once what took their places is discarded with them, %s", async (_case, paths) => {
      await rm(folder.pathOf("notes"));
      await folder.writeAsync("notes/new.txt", "new\n");
      await rename(folder.pathOf("docs"), path.join(repository.root, "moved"));
      await folder.writeAsync("docs", "new\n");

      assert.equal(await folder.discardAsync(paths), null);

      assert.deepEqual([folder.read("notes"), folder.read("docs/a.txt"), await folder.statusAsync()], ["notes\n", "docs\n", ""]);
    });

  test("puts a file back where an empty folder took its place", async () => {
    await rm(folder.pathOf("notes"));
    await mkdir(folder.pathOf("notes/empty"), { recursive: true });

    assert.deepEqual([await folder.discardAsync(["notes"]), folder.read("notes")], [null, "notes\n"]);
  });

  test("refuses a discard of every change when an ignored file would go with a new one, before it takes a checkpoint", async () => {
    await rm(folder.pathOf("notes"));
    await folder.writeAsync("notes/new.txt", "new\n");
    await folder.writeAsync("notes/kept.log", "ignored\n");

    assert.equal(await folder.discardAsync([], true), noRoom("notes", "notes/kept.log"));

    assert.deepEqual([folder.checkpoints.captures, folder.read("notes/new.txt"), folder.read("notes/kept.log")], [[], "new\n", "ignored\n"]);
  });

  test("leaves a file edited while the checkpoint is taken, names it, discards the rest, and keeps only the rest for the undo", async () => {
    for (const file of ["a.txt", "b.txt", "new.txt", "other.txt"])
      await folder.writeAsync(file, "edited\n");
    folder.checkpoints.onCapture = async () => {
      folder.write("a.txt", "edited again\n");
      folder.write("new.txt", "written again\n");
    };

    assert.equal(await folder.discardAsync(["a.txt", "b.txt", "new.txt", "other.txt"], true),
      "Changed since the discard began, so left as they are: new.txt, a.txt. 2 other files were discarded.");

    assert.deepEqual(["a.txt", "b.txt", "new.txt", "other.txt"].map(t => folder.read(t)), ["edited again\n", "b\n", "written again\n", null]);
    assert.deepEqual([folder.entry?.undo, folder.entry?.paths], [UndoMode.Checkpoint, ["b.txt", "other.txt"]]);
  });

  test("leaves a file's place alone once a folder with new work, or a file above it, took it while the checkpoint is taken", async () => {
    await rm(folder.pathOf("notes"));
    await rm(folder.pathOf("docs"), { recursive: true });
    await folder.writeAsync("a.txt", "edited\n");
    folder.checkpoints.onCapture = async () => {
      await folder.writeAsync("notes/new.txt", "work\n");
      folder.write("docs", "work\n");
    };

    assert.equal(await folder.discardAsync(["a.txt", "docs/a.txt", "notes"], true), "Changed since the discard began, so left as they are: docs/a.txt, notes. 1 other file was discarded.");

    assert.deepEqual([folder.read("a.txt"), folder.read("notes/new.txt"), folder.read("docs")], ["a\n", "work\n", "work\n"]);
  });

  test("leaves a deleted file that is there again, and new files that are folders now", async () => {
    await rm(folder.pathOf("notes"));
    await folder.writeAsync("new.txt", "new\n");
    folder.checkpoints.onCapture = async () => {
      folder.write("notes", "written again\n");
      await rm(folder.pathOf("new.txt"));
      await folder.writeAsync("new.txt/work.txt", "work\n");
    };

    assert.equal(await folder.discardAsync([], true), "Changed since the discard began, so left as they are: new.txt, notes. Nothing was discarded.");

    assert.deepEqual([folder.read("notes"), folder.read("new.txt/work.txt"), folder.entry], ["written again\n", "work\n", undefined]);
  });

  test("leaves a tracked file edited while the new ones are removed, and a new file made while the tracked ones are put back", async () => {
    for (const file of ["a.txt", "b.txt", "new.txt"])
      await folder.writeAsync(file, "edited\n");
    folder.runner.finishing = command => {
      if (command.startsWith("clean"))
        folder.write("a.txt", "edited again\n");
    };
    folder.runner.starting = command => {
      if (command.startsWith("restore"))
        folder.write("new.txt", "written again\n");
    };

    assert.equal(await folder.discardAsync(["a.txt", "b.txt", "new.txt"]), "Changed since the discard began, so left as it is: a.txt. 2 other files were discarded.");

    assert.deepEqual(["a.txt", "b.txt", "new.txt"].map(t => folder.read(t)), ["edited again\n", "b\n", "written again\n"]);
  });

  test("checks the paths of each run of git right before it, so an edit during the run before stays", async () => {
    const files = Array.from({ length: 2_501 }, (_, i) => `many/${String(i).padStart(4, "0")}.txt`);
    await mkdir(folder.pathOf("many"));
    for (const file of files)
      folder.write(file, "many\n");
    await repository.runGitAsync(["add", "many"]);
    for (const file of files)
      folder.write(file, "edited\n");
    let runs = 0;
    folder.runner.finishing = command => {
      if (command.startsWith("restore") && ++runs === 1)
        folder.write("many/2500.txt", "edited again\n");
    };

    assert.equal(await folder.discardAsync(["many"]), "Changed since the discard began, so left as it is: many/2500.txt. 2500 other files were discarded.");

    assert.deepEqual([runs, folder.read("many/2499.txt"), folder.read("many/2500.txt")], [1, "many\n", "edited again\n"]);
  });

  test("names the first five files it left, and counts the others", async () => {
    const files = ["1", "2", "3", "4", "5", "6", "7"].map(t => `${t}.txt`);
    for (const file of files)
      await folder.writeAsync(file, "new\n");
    folder.checkpoints.onCapture = async () => files.forEach(t => folder.write(t, "written again\n"));

    assert.equal(await folder.discardAsync([], true), "Changed since the discard began, so left as they are: 1.txt, 2.txt, 3.txt, 4.txt, 5.txt and 2 others. Nothing was discarded.");
  });

  test("records the new files it removed, for one undo, when git then can't put the tracked ones back", async () => {
    await folder.writeAsync("a.txt", "edited\n");
    await folder.writeAsync("new.txt", "new\n");
    folder.runner.failing = "restore --worktree";

    await assert.rejects(folder.discardAsync(["a.txt", "new.txt"], true), GitFailedException);

    assert.deepEqual([folder.read("a.txt"), folder.read("new.txt"), folder.entry?.undo, folder.entry?.paths], ["edited\n", null, UndoMode.Checkpoint, ["new.txt"]]);
  });

  test.skipIf(process.platform !== "linux")("refuses to put a file back where a folder whose name isn't UTF-8 holds a file, beside an empty one whose name reads the same (on Linux, whose file system takes such names)", async () => {
    await rm(folder.pathOf("notes"));
    await mkdir(folder.pathOf("notes/a\ufffdb"), { recursive: true });
    const odd = Buffer.concat([Buffer.from(`${folder.pathOf("notes")}/a`), Buffer.from([0xff]), Buffer.from("b")]);
    const work = Buffer.concat([odd, Buffer.from("/work.txt")]);
    await mkdir(odd);
    writeFileSync(work, "work\n");

    assert.deepEqual([await folder.discardAsync(["notes"]), await folder.discardAsync([])], [noRoom("notes", "notes/a\ufffdb/work.txt"), "DiscardNameException"]);

    assert.deepEqual([readFileSync(work, "utf8"), folder.read("notes/a\ufffdb/work.txt")], ["work\n", null]);
  });

  test("leaves files that are gone since the status as they are, and keeps only the others for the undo", async () => {
    for (const file of ["a.txt", "b.txt", "new.txt", "other.txt"])
      await folder.writeAsync(file, "edited\n");
    folder.checkpoints.onCapture = async () => {
      await rm(folder.pathOf("a.txt"));
      await rm(folder.pathOf("new.txt"));
    };

    assert.equal(await folder.discardAsync([], true), "Changed since the discard began, so left as they are: new.txt, a.txt. 2 other files were discarded.");

    assert.deepEqual([["a.txt", "b.txt", "new.txt", "other.txt"].map(t => folder.read(t)), folder.entry?.paths], [[null, "b\n", null, null], ["b.txt", "other.txt"]]);
  });

  test.each([
    ["staged", async (): Promise<unknown> => await repository.runGitAsync(["add", "a.txt", "new.txt"]), ["new.txt", "a.txt"]],
    ["ignored, or taken out of the index,", async (): Promise<unknown> => {
      await repository.writeAsync(".git/info/exclude", "new.txt\n");
      return await repository.runGitAsync(["rm", "--quiet", "--cached", "a.txt"]);
    }, ["new.txt", "a.txt"]],
    ["made executable in the index", async (): Promise<unknown> =>
      await repository.runGitAsync(["update-index", "--cacheinfo", `100755,${(await repository.runGitAsync(["rev-parse", ":a.txt"])).trim()},a.txt`]), ["a.txt"]]
  ])("leaves files %s while the checkpoint is taken, though the files themselves stay the same, and discards the rest", async (_case, changeAsync, left) => {
    const files = ["a.txt", "b.txt", "new.txt", "other.txt"];
    for (const file of files)
      await folder.writeAsync(file, "edited\n");
    folder.checkpoints.onCapture = async () => {
      await changeAsync();
    };
    const done = files.filter(t => !left.includes(t));

    assert.equal(await folder.discardAsync(files, true), `Changed since the discard began, so left as ${left.length === 1 ? "it is" : "they are"}: ${left.join(", ")}. ${done.length} other files were discarded.`);

    assert.deepEqual([left.map(t => folder.read(t)), folder.read("b.txt"), folder.read("other.txt"), folder.entry?.paths], [left.map(() => "edited\n"), "b\n", null, done]);
  });

  test("leaves a file that git add -N marked once it is staged, also while it is empty, and discards one that still is only marked", async () => {
    await folder.writeAsync("marked.txt", "new\n");
    await folder.writeAsync("staged.txt", "new\n");
    await folder.writeAsync("empty.txt", "");
    await repository.runGitAsync(["add", "--intent-to-add", "marked.txt", "staged.txt", "empty.txt"]);
    folder.checkpoints.onCapture = async () => {
      await repository.runGitAsync(["add", "staged.txt", "empty.txt"]);
    };

    assert.equal(await folder.discardAsync(["empty.txt", "marked.txt", "staged.txt"], true),
      "Changed since the discard began, so left as they are: empty.txt, staged.txt. 1 other file was discarded.");

    assert.deepEqual([folder.read("staged.txt"), folder.entry?.paths], ["new\n", ["marked.txt"]]);
  });

  test("leaves a file staged while it was empty once it is only marked by git add -N, and discards one that is still staged", async () => {
    await folder.writeAsync("marked.txt", "");
    await folder.writeAsync("staged.txt", "");
    await repository.runGitAsync(["add", "marked.txt", "staged.txt"]);
    await folder.writeAsync("marked.txt", "work\n");
    await folder.writeAsync("staged.txt", "work\n");
    folder.checkpoints.onCapture = async () => {
      await repository.runGitAsync(["restore", "--staged", "marked.txt"]);
      await repository.runGitAsync(["add", "--intent-to-add", "marked.txt"]);
    };

    assert.equal(await folder.discardAsync(["marked.txt", "staged.txt"], true), "Changed since the discard began, so left as it is: marked.txt. 1 other file was discarded.");

    assert.deepEqual([folder.read("marked.txt"), folder.read("staged.txt"), folder.entry?.paths], ["work\n", "", ["staged.txt"]]);
  });

  test.each(["--skip-worktree", "--assume-unchanged"])("leaves a file once the index holds it back with %s, and discards the others", async option => {
    await folder.writeAsync("a.txt", "edited\n");
    await folder.writeAsync("docs/a.txt", "edited\n");
    folder.checkpoints.onCapture = async () => {
      await repository.runGitAsync(["update-index", option, "a.txt"]);
    };

    assert.equal(await folder.discardAsync(["a.txt", "docs/a.txt"], true), "Changed since the discard began, so left as it is: a.txt. 1 other file was discarded.");

    assert.deepEqual([folder.read("a.txt"), folder.entry?.paths], ["edited\n", ["docs/a.txt"]]);
  });

  test("discards every change beside another repository, which git never removes, without naming it", async () => {
    await repository.runGitAsync(["init", "--quiet", "inner"]);
    await folder.writeAsync("inner/work.txt", "work\n");
    await folder.writeAsync("a.txt", "edited\n");

    assert.equal(await folder.discardAsync([]), null);

    assert.deepEqual([folder.read("a.txt"), folder.read("inner/work.txt")], ["a\n", "work\n"]);
  });

  test("records the new files git removed before it failed, for one undo", async () => {
    await folder.writeAsync("new.txt", "new\n");
    folder.runner.finishing = command => {
      if (command.startsWith("clean"))
        throw new GitFailedException("clean", { text: "", source: UntrustedSource.Repository });
    };

    await assert.rejects(folder.discardAsync(["new.txt"], true), GitFailedException);

    assert.deepEqual([folder.read("new.txt"), folder.entry?.undo, folder.entry?.paths], [null, UndoMode.Checkpoint, ["new.txt"]]);
  });

  test("puts nothing back when the index can't be listed whole", async () => {
    await folder.writeAsync("a.txt", "edited\n");
    folder.checkpoints.onCapture = async () => {
      folder.runner.truncating = "ls-files -z -v --stage";
    };

    await assert.rejects(folder.discardAsync(["a.txt"], true), (error: unknown) => error instanceof GitFailedException && error.command === "ls-files");

    assert.deepEqual([folder.read("a.txt"), folder.entry], ["edited\n", undefined]);
  });
});
