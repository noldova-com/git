/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, mkdir, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { PermissionDetailKind } from "@noldova/desktop.runtime";
import { FailureCode, FileState, GitCode, GitNames, type GitJournalEntry, GitStatus, UndoMode } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { NoRoomException } from "../../src/exceptions/no-room.exception.ts";
import { NothingToStashException } from "../../src/exceptions/nothing-to-stash.exception.ts";
import { StashUnlistedException } from "../../src/exceptions/stash-unlisted.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import { UndoMovedException } from "../../src/exceptions/undo-moved.exception.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StashWriter } from "../../src/services/stash.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { GitRefusals } from "../fixtures/git-refusals.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { StatusEntries } from "../fixtures/status-entries.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

class StashRepository {
  private readonly repository: RepositoryFixture;
  private readonly supervisor: DesktopFixture;
  private readonly runner: ProgramRunner;
  private readonly statuses: StatusReader;
  private readonly snapshots: RefSnapshotReader;
  private readonly journal: Journal;
  private readonly writes: WriteRunner;
  private readonly folders: RepositoryFolders;
  private readonly store: CheckpointStore;

  public constructor(repository: RepositoryFixture, supervisor: DesktopFixture, runner: ProgramRunner, statuses: StatusReader, snapshots: RefSnapshotReader,
    journal: Journal, writes: WriteRunner, folders: RepositoryFolders, store: CheckpointStore) {
    this.repository = repository;
    this.supervisor = supervisor;
    this.runner = runner;
    this.statuses = statuses;
    this.snapshots = snapshots;
    this.journal = journal;
    this.writes = writes;
    this.folders = folders;
    this.store = store;
  }

  public async statusAsync(): Promise<string> {
    return await this.repository.runGitAsync(["status", "--porcelain=v1", "--untracked-files=all"]);
  }

  public async stashListAsync(): Promise<readonly string[]> {
    return (await this.repository.runGitAsync(["stash", "list", "--format=%s"])).split("\n").filter(t => t.length > 0);
  }

  public async stashIdAsync(): Promise<string> {
    return (await this.repository.runGitAsync(["rev-parse", "refs/stash"])).trim();
  }

  public async fingerprintAsync(): Promise<string> {
    return (await this.statuses.readAsync(this.folders)).fingerprint;
  }

  public async stashAsync(message: string | null, includeUntracked: boolean): Promise<GitJournalEntry> {
    await this.writes.runAsync(this.folders, await this.fingerprintAsync(), new StashWriter(this.runner, this.statuses, message, includeUntracked), null);
    const entry: GitJournalEntry | undefined = this.journal.read(this.folders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(entry));
    return entry;
  }

  public async stashDirectlyAsync(): Promise<void> {
    await new StashWriter(this.runner, this.statuses, null, true).runAsync(this.folders, await this.statuses.readAsync(this.folders));
  }

  public async undoAsync(entry: GitJournalEntry): Promise<void> {
    await this.writes.runAsync(this.folders, await this.fingerprintAsync(), new UndoWriter(this.runner, AppDatabases.none, this.snapshots, this.journal, this.store, entry.id), null);
  }

  public async changeAsync(): Promise<void> {
    await this.repository.writeAsync("a.txt", "staged\n");
    await this.repository.runGitAsync(["add", "a.txt"]);
    await this.repository.writeAsync("a.txt", "staged and more\n");
    await this.repository.writeAsync("new.txt", "new\n");
  }

  public async refusesListingAsync(failing: string | null, truncating: string | null): Promise<void> {
    await this.changeAsync();
    const entry: GitJournalEntry = await this.stashAsync(null, true);
    const stash: string = await this.stashIdAsync();
    const entries: readonly GitJournalEntry[] = this.journal.read(this.folders.commonGitFolder).entries;
    const scripted: ScriptedRunnerFixture = new ScriptedRunnerFixture(this.supervisor.context);
    scripted.failing = failing;
    scripted.truncating = truncating;

    const write: UndoWriter = new UndoWriter(scripted, AppDatabases.none, this.snapshots, this.journal, this.store, entry.id);
    const undo: Promise<void> = this.writes.runAsync(this.folders, await this.fingerprintAsync(), write, null);

    await assert.rejects(undo, (error: unknown) => error instanceof UndoMovedException);
    assert.deepEqual([await this.statusAsync(), await this.stashIdAsync(), this.journal.read(this.folders.commonGitFolder).entries], ["", stash, entries]);
  }
}

class UndoMoves {
  public readonly messages: string[] = [];

  public refused(error: unknown): boolean {
    assert.ok(error instanceof UndoMovedException);
    this.messages.push(error.message);
    return true;
  }
}

describe("StashWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let statuses: StatusReader;
  let snapshots: RefSnapshotReader;
  let journal: Journal;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  const store: CheckpointStore = new CheckpointStore(() => null);
  let stashes: StashRepository;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    statuses = new StatusReader(runner, AppDatabases.none);
    snapshots = new RefSnapshotReader(runner, supervisor.context);
    journal = new Journal();
    writes = new WriteRunner(statuses, snapshots, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    stashes = new StashRepository(repository, supervisor, runner, statuses, snapshots, journal, writes, folders, store);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("stashes the changes with their message, the untracked file only when asked, never asking, and keeps each stash's commit for its undo", async () => {
    await stashes.changeAsync();

    const tracked = await stashes.stashAsync("Half-done lanes", false);
    const afterTracked = [await stashes.statusAsync(), await stashes.stashListAsync(), tracked.checkpoint === await stashes.stashIdAsync()];
    const untracked = await stashes.stashAsync(null, true);

    assert.deepEqual(afterTracked, ["?? new.txt\n", ["On main: Half-done lanes"], true]);
    assert.deepEqual([await stashes.statusAsync(), (await stashes.stashListAsync()).length, untracked.method, untracked.undo, untracked.checkpoint, untracked.paths,
      tracked.undo],
      ["", 2, GitNames.stashMethod, UndoMode.Stash, await stashes.stashIdAsync(), [], UndoMode.Stash]);
    assert.equal(await new StashWriter(runner, statuses, null, false).requestAsync(), null);
  });

  test("refuses a folder without changes, or with only untracked files while they are left out, without running git stash", async () => {
    const refused = GitRefusals.of(NothingToStashException, FailureCode.Git, GitCode.NothingToStash, "There are no changes to stash.");

    await assert.rejects(stashes.stashAsync(null, false), refused);
    await repository.writeAsync("new.txt", "new\n");
    await assert.rejects(stashes.stashAsync(null, false), refused);

    assert.deepEqual([await stashes.stashListAsync(), journal.read(folders.commonGitFolder).entries], [[], []]);
  });

  test.each([
    ["a new file left out", "a.txt/new.txt", false, "a.txt/new.txt"], ["an ignored file", "a.txt/kept.log", true, "a.txt/kept.log"]
  ])("refuses to stash where a folder with %s is in a file's place, before git makes a stash", async (_case, file, includeUntracked, blocker) => {
    await writeFile(path.join(repository.gitFolder, "info", "exclude"), "*.log\n");
    await rm(path.join(repository.folder, "a.txt"));
    await mkdir(path.join(repository.folder, "a.txt"));
    await repository.writeAsync(file, "work\n");
    const before = await stashes.statusAsync();

    await assert.rejects(stashes.stashAsync(null, includeUntracked), (error: unknown) => error instanceof NoRoomException && error.code === FailureCode.Refused
      && error.message === `a.txt can't be put back while ${blocker} is in its place. Nothing was changed. Move ${blocker} somewhere else first.`);

    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync(), journal.read(folders.commonGitFolder).entries], [before, [], []]);
  });

  test("refuses to stash a staged rename while an ignored folder is in the old file's place, and stashes new files that are in a file's place with it", async () => {
    await writeFile(path.join(repository.gitFolder, "info", "exclude"), "*.log\n");
    await repository.runGitAsync(["mv", "a.txt", "b.txt"]);
    await mkdir(path.join(repository.folder, "a.txt"));
    await repository.writeAsync("a.txt/kept.log", "ignored\n");
    await assert.rejects(stashes.stashAsync(null, true), NoRoomException);
    await rm(path.join(repository.folder, "a.txt", "kept.log"));
    await repository.writeAsync("a.txt/new.txt", "new\n");

    await stashes.stashAsync(null, true);

    assert.deepEqual([await stashes.statusAsync(), (await stashes.stashListAsync()).length], ["", 1]);
  });

  test.each([["removed from", ["rm", "--quiet", "--cached", "a.txt"]], ["renamed in", ["mv", "a.txt", "b.txt"]]])(
    "refuses to stash a file %s the index while a file it leaves out stands at its path, and takes that file along when it is asked to", async (_case, change) => {
      await repository.runGitAsync(change);
      await repository.writeAsync("a.txt", "work\n");
      const before = await stashes.statusAsync();

      await assert.rejects(stashes.stashAsync(null, false), NoRoomException);
      const refused = [await stashes.statusAsync(), await stashes.stashListAsync()];
      await stashes.stashAsync(null, true);

      assert.deepEqual([refused, await stashes.statusAsync(), await repository.runGitAsync(["show", "refs/stash^3:a.txt"])], [[before, []], "", "work\n"]);
    });

  test("refuses to stash a file removed from the index while an ignored file stands at its path", async () => {
    await repository.runGitAsync(["rm", "--quiet", "--cached", "a.txt"]);
    await repository.writeAsync("a.txt", "work\n");
    await writeFile(path.join(repository.gitFolder, "info", "exclude"), "a.txt\n");

    await assert.rejects(stashes.stashAsync(null, true), NoRoomException);

    assert.deepEqual([await readFile(path.join(repository.folder, "a.txt"), "utf8"), await stashes.stashListAsync()], ["work\n", []]);
  });

  test("refuses to stash a rename that only changes the name's case where case is ignored, since git would save it and then stop, and stashes it elsewhere", async () => {
    const ignoresCase = await access(path.join(repository.folder, "A.TXT")).then(() => true, () => false);
    await repository.runGitAsync(["mv", "a.txt", "A.txt"]);
    const before = await stashes.statusAsync();

    const stash = stashes.stashAsync(null, false);
    if (ignoresCase)
      await assert.rejects(stash, { message: "a.txt can't be put back while A.txt is in its place. Nothing was changed. Move A.txt somewhere else first." });
    else
      await stash;

    assert.deepEqual([await stashes.statusAsync(), (await stashes.stashListAsync()).length], ignoresCase ? [before, 0] : ["", 1]);
  });

  test.skipIf(process.platform !== "linux")("refuses to stash a staged rename while an ignored file is in the place of its old file, whose name isn't UTF-8, beside a new file whose name reads the same (on Linux, whose file system takes such names)", async () => {
    const odd = Buffer.concat([Buffer.from(`${repository.folder}/a`), Buffer.from([0xff]), Buffer.from("b")]);
    await rename(path.join(repository.folder, "a.txt"), odd);
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Odd"]);
    await rename(odd, path.join(repository.folder, "plain.txt"));
    await repository.runGitAsync(["add", "--all"]);
    await writeFile(path.join(repository.gitFolder, "info", "exclude"), "*.log\n");
    await mkdir(odd);
    await writeFile(Buffer.concat([odd, Buffer.from("/kept.log")]), "ignored\n");
    await repository.writeAsync("a\ufffdb", "new\n");

    await assert.rejects(stashes.stashAsync(null, true), (error: unknown) => error instanceof NoRoomException && error.message.includes("while a\ufffdb/kept.log is in its place"));

    assert.deepEqual(await stashes.stashListAsync(), []);
  });

  test("refuses to stash on a status that was cut short, since not every file can be checked", async () => {
    await stashes.changeAsync();
    const status = await statuses.readAsync(folders);
    const cut = new GitStatus(status.branch, status.head, status.upstream, status.entries, true, status.fingerprint, status.operation, status.remote);

    assert.throws(() => new StashWriter(runner, statuses, null, true).refuse(cut), (error: unknown) => error instanceof StashUnlistedException && error.code === FailureCode.Refused);
  });

  test.each<[string, string[], string]>([
    ["a folder with new work took a changed file's place", [], "a.txt/new.txt"], ["a file that hadn't changed is renamed", ["mv", "b.txt", "c.txt"], "b.txt"],
    ["a changed file is taken out of the index", ["rm", "--quiet", "--cached", "a.txt"], "a.txt"], ["a new file is staged", ["add", "new.txt"], "new.txt"]
  ])("starts no stash when %s while the last stash is read", async (_case, change, file) => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Another file"]);
    await repository.writeAsync("a.txt", "edited\n");
    await repository.writeAsync("new.txt", "new\n");
    const status = await statuses.readAsync(folders);
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    const commands: string[] = [];
    scripted.starting = command => commands.push(command);
    vi.spyOn(scripted, "runAsync").mockImplementationOnce(async run => {
      if (change.length > 0)
        await repository.runGitAsync(change);
      else {
        await rm(path.join(repository.folder, "a.txt"));
        await mkdir(path.join(repository.folder, "a.txt"));
      }
      if (file !== "new.txt")
        await repository.writeAsync(file, "work\n");
      return await runner.runAsync(run);
    });

    await assert.rejects(new StashWriter(scripted, statuses, null, false).runAsync(folders, status), StatusMovedException);

    assert.deepEqual([commands.filter(t => t.includes("stash push")), await stashes.stashListAsync(), await readFile(path.join(repository.folder, file), "utf8")],
      [[], [], file === "new.txt" ? "new\n" : "work\n"]);
  });

  test("goes over the changes a fixed number of times, however many there are", async () => {
    const status = await statuses.readAsync(folders);
    const count = 2_000;
    let reads = 0;
    const entries = new Proxy(Array.from({ length: count }, (_, i) => StatusEntries.of(`many/${i}.txt`, FileState.Modified, FileState.Unmodified)), {
      get(target, key, receiver): unknown {
        reads++;
        return Reflect.get(target, key, receiver);
      }
    });
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    scripted.failing = "stash push";
    const many = new GitStatus(status.branch, status.head, status.upstream, entries, false, status.fingerprint, status.operation, status.remote);

    vi.spyOn(statuses, "readUncountedAsync").mockResolvedValueOnce(many);

    await assert.rejects(new StashWriter(scripted, statuses, null, false).runAsync(folders, many), GitFailedException);

    assert.ok(reads < count * 10, `${reads} reads`);
  });

  test("refuses a folder whose only change is inside a submodule, and journals nothing and keeps the older stash when git makes no stash", async () => {
    const source = path.join(repository.root, "library");
    await repository.runGitAsync(["init", "--quiet", source]);
    await writeFile(path.join(source, "library.txt"), "a\n");
    await repository.runGitAsync(["-C", source, "add", "library.txt"]);
    await repository.runGitAsync(["-C", source, "commit", "--quiet", "-m", "library"]);
    await repository.runGitAsync(["-c", "protocol.file.allow=always", "submodule", "--quiet", "add", source, "library"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add the library"]);
    await repository.writeAsync(path.join("library", "inside.txt"), "inside\n");

    await assert.rejects(stashes.stashAsync(null, true), (error: unknown) => error instanceof NothingToStashException);
    await assert.rejects(stashes.stashDirectlyAsync(), (error: unknown) => error instanceof NothingToStashException);
    const withoutStash = await stashes.stashListAsync();
    await repository.writeAsync("a.txt", "older\n");
    await repository.runGitAsync(["stash", "push", "--quiet"]);
    const older = await stashes.stashIdAsync();
    await assert.rejects(stashes.stashDirectlyAsync(), (error: unknown) => error instanceof NothingToStashException);

    assert.deepEqual([withoutStash, (await stashes.stashListAsync()).length, await stashes.stashIdAsync(), journal.read(folders.commonGitFolder).entries],
      [[], 1, older, []]);
    await access(path.join(repository.folder, "library", "inside.txt"));
  });

  test("fails with git's own words when git can't save the stash, leaving the changes and no stash", async () => {
    await stashes.changeAsync();
    await repository.writeAsync(".git/refs/stash.lock", "");
    const before = await stashes.statusAsync();

    await assert.rejects(stashes.stashAsync(null, true), (error: unknown) =>
      error instanceof GitFailedException && error.command === "stash" && (error.output?.text ?? "").includes("Cannot save the current status"));

    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync(), journal.read(folders.commonGitFolder).entries], [before, [], []]);
  });

  test("fails as git's failure when another git holds the index, though git 2.39 says nothing then, leaving the changes and no stash", async () => {
    await stashes.changeAsync();
    await repository.writeAsync(".git/index.lock", "");
    const before = await stashes.statusAsync();

    await assert.rejects(stashes.stashAsync(null, true), (error: unknown) => error instanceof GitFailedException && error.command === "stash");

    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync(), journal.read(folders.commonGitFolder).entries], [before, [], []]);
  });

  test("asks an agent's undo of a stash naming the stash's commit it pops", async () => {
    await stashes.changeAsync();
    const entry = await stashes.stashAsync(null, true);

    const request = await new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, entry.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual(request?.details, [{ label: "Stash", kind: PermissionDetailKind.Code, value: await stashes.stashIdAsync() }]);
  });

  test("undoes a stash by popping it back with its index: the staged change staged, the rest changed and the untracked file back", async () => {
    await stashes.changeAsync();
    const before = await stashes.statusAsync();
    const entry = await stashes.stashAsync(null, true);

    await stashes.undoAsync(entry);

    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync(), journal.read(folders.commonGitFolder).entries.map(t => t.method)],
      [before, [], [GitNames.undoMethod]]);
    assert.ok((await repository.runGitAsync(["diff", "--cached", "--", "a.txt"])).includes("+staged"));
  });

  test("keeps the stash and changes nothing when an ignored file is at or in the way of an untracked file it holds, and pops it once they are gone", async () => {
    await mkdir(path.join(repository.folder, "lib"));
    await repository.writeAsync(path.join("lib", "kept.ts"), "kept\n");
    await repository.runGitAsync(["add", "lib"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add the library"]);
    await stashes.changeAsync();
    await mkdir(path.join(repository.folder, "notes"));
    await repository.writeAsync(path.join("notes", "todo.txt"), "todo\n");
    await repository.writeAsync(path.join("lib", "new.ts"), "new\n");
    const before = await stashes.statusAsync();
    const entry = await stashes.stashAsync(null, true);
    const stash = await stashes.stashIdAsync();
    const exclude = path.join(repository.gitFolder, "info", "exclude");
    await mkdir(path.dirname(exclude), { recursive: true });
    await writeFile(exclude, "new.txt\nnotes\n");

    await repository.writeAsync("new.txt", "ignored\n");
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => error instanceof UndoMovedException);
    const atPath = [await stashes.statusAsync(), await stashes.stashIdAsync()];
    await unlink(path.join(repository.folder, "new.txt"));
    await repository.writeAsync("notes", "a file where the folder goes\n");
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => error instanceof UndoMovedException);
    const inTheWay = [await stashes.statusAsync(), await stashes.stashIdAsync()];
    await unlink(path.join(repository.folder, "notes"));
    await writeFile(exclude, "");
    await stashes.undoAsync(entry);

    assert.deepEqual([atPath, inTheWay], [["", stash], ["", stash]]);
    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync()], [before, []]);
  });

  test("keeps the stash and changes nothing when an ignored link whose target is gone is at or in the way of an untracked file it holds", async () => {
    await stashes.changeAsync();
    await mkdir(path.join(repository.folder, "notes"));
    await repository.writeAsync(path.join("notes", "todo.txt"), "todo\n");
    const entry = await stashes.stashAsync(null, true);
    const stash = await stashes.stashIdAsync();
    const exclude = path.join(repository.gitFolder, "info", "exclude");
    await mkdir(path.dirname(exclude), { recursive: true });
    await writeFile(exclude, "new.txt\nnotes\n");

    await symlink(path.join(repository.root, "gone"), path.join(repository.folder, "new.txt"), "junction");
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => error instanceof UndoMovedException);
    const atPath = [await stashes.statusAsync(), await stashes.stashIdAsync()];
    await unlink(path.join(repository.folder, "new.txt"));
    await symlink(path.join(repository.root, "gone"), path.join(repository.folder, "notes"), "junction");
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => error instanceof UndoMovedException);

    assert.deepEqual([atPath, [await stashes.statusAsync(), await stashes.stashIdAsync()]], [["", stash], ["", stash]]);
  });

  test("refuses as stale, keeps the stash and journals nothing when the listing of its untracked files fails", async () => {
    await stashes.refusesListingAsync("ls-tree", null);
  });

  test("refuses as stale, keeps the stash and journals nothing when the listing of its untracked files is cut short", async () => {
    await stashes.refusesListingAsync(null, "ls-tree");
  });

  test("pops a stash without untracked files back, which has no third parent to list", async () => {
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "staged and more\n");
    const before = await stashes.statusAsync();
    const entry = await stashes.stashAsync(null, false);

    await stashes.undoAsync(entry);

    assert.deepEqual([await stashes.statusAsync(), await stashes.stashListAsync()], [before, []]);
  });

  test("keeps the stash and changes nothing when it couldn't pop cleanly: changes in the folder, HEAD moved, or a newer stash", async () => {
    await stashes.changeAsync();
    const entry = await stashes.stashAsync(null, true);
    const stash = await stashes.stashIdAsync();
    const moved: UndoMoves = new UndoMoves();

    await repository.writeAsync("a.txt", "in the way\n");
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => moved.refused(error));
    const dirty = [await stashes.statusAsync(), await stashes.stashIdAsync()];
    await repository.runGitAsync(["commit", "--quiet", "-am", "Move HEAD"]);
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => moved.refused(error));
    const headMoved = [await stashes.statusAsync(), await stashes.stashIdAsync()];
    await repository.runGitAsync(["reset", "--quiet", "--hard", "HEAD~1"]);
    await repository.writeAsync("other.txt", "other\n");
    await repository.runGitAsync(["stash", "push", "--quiet", "--include-untracked"]);
    await assert.rejects(stashes.undoAsync(entry), (error: unknown) => moved.refused(error));

    assert.deepEqual([dirty, headMoved], [[" M a.txt\n", stash], ["", stash]]);
    assert.deepEqual(moved.messages, ["Changes in the working folder are in the way of putting the stash back. Nothing was undone: discard them and undo again, or apply or pop the stash yourself from Stashes in the Repository view.",
      "Something the write changed has moved since, so undoing it would lose that change. Nothing was undone: look at what changed in History, and change it back yourself if you still want to.", "Something the write changed has moved since, so undoing it would lose that change. Nothing was undone: look at what changed in History, and change it back yourself if you still want to."]);
    assert.deepEqual([await stashes.statusAsync(), (await stashes.stashListAsync()).length, journal.find(folders.commonGitFolder, entry.id)?.id], ["", 2, entry.id]);
  });
});
