/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmodSync, existsSync } from "node:fs";
import { chmod, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import "@noldova/context.core";
import { RestoreOutcome, RestoreResult } from "@noldova/checkpoints.protocol";
import { PermissionDetailKind } from "@noldova/desktop.runtime";
import { FailureCode, GitCode, GitNames, type GitJournalEntry, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CheckpointGoneException } from "../../src/exceptions/checkpoint-gone.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { PickDuringOperationException } from "../../src/exceptions/pick-during-operation.exception.ts";
import { StashGoneException } from "../../src/exceptions/stash-gone.exception.ts";
import { UndoDuringOperationException } from "../../src/exceptions/undo-during-operation.exception.ts";
import { UndoMovedException } from "../../src/exceptions/undo-moved.exception.ts";
import { UndoPathsChangedException } from "../../src/exceptions/undo-paths-changed.exception.ts";
import { WriteOutcomeUnknownException } from "../../src/exceptions/write-outcome-unknown.exception.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { WriteCheckpoint } from "../../src/models/write-checkpoint.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StashEntryWriter } from "../../src/services/stash-entry.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { GitRefusals } from "../fixtures/git-refusals.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

class StashEntryRepository {
  private readonly repository: RepositoryFixture;
  private readonly runner: ScriptedRunnerFixture;
  private readonly statuses: StatusReader;
  private readonly snapshots: RefSnapshotReader;
  private readonly journal: Journal;
  private readonly writes: WriteRunner;
  private readonly folders: RepositoryFolders;
  private readonly store: CheckpointStore;

  public constructor(repository: RepositoryFixture, runner: ScriptedRunnerFixture, statuses: StatusReader, snapshots: RefSnapshotReader, journal: Journal,
    writes: WriteRunner, folders: RepositoryFolders, store: CheckpointStore) {
    this.repository = repository;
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

  public async stashesAsync(): Promise<readonly string[]> {
    return (await this.repository.runGitAsync(["stash", "list", "--format=%H %gs"])).split("\n").filter(t => t.length > 0);
  }

  public async stashIdAsync(entry: number = 0): Promise<string> {
    return (await this.repository.runGitAsync(["rev-parse", `stash@{${entry}}`])).trim();
  }

  public async fingerprintAsync(): Promise<string> {
    return (await this.statuses.readAsync(this.folders)).fingerprint;
  }

  public async contentAsync(file: string): Promise<string | null> {
    return existsSync(path.join(this.repository.folder, file)) ? await readFile(path.join(this.repository.folder, file), "utf8") : null;
  }

  public async runAsync(method: string, id: string, checkpointStore: CheckpointStore = this.store): Promise<GitJournalEntry> {
    await this.writes.runAsync(this.folders, await this.fingerprintAsync(), new StashEntryWriter(this.runner, AppDatabases.none, checkpointStore, method, id), null);
    const entry: GitJournalEntry | undefined = this.journal.read(this.folders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(entry));

    return entry;
  }

  public async undoAsync(entry: GitJournalEntry): Promise<void> {
    await this.writes.runAsync(this.folders, await this.fingerprintAsync(), new UndoWriter(this.runner, AppDatabases.none, this.snapshots, this.journal, this.store, entry.id), null);
  }

  public async stashChangesAsync(message: string): Promise<string> {
    await this.repository.writeAsync("a.txt", "staged\n");
    await this.repository.runGitAsync(["add", "a.txt"]);
    await this.repository.writeAsync("a.txt", "staged and more\n");
    await this.repository.writeAsync("new.txt", "new\n");
    await this.repository.runGitAsync(["stash", "push", "--quiet", "--include-untracked", "--message", message]);

    return await this.stashIdAsync();
  }

  public async conflictAsync(): Promise<string> {
    await this.repository.writeAsync("a.txt", "stashed\n");
    await this.repository.runGitAsync(["stash", "push", "--quiet", "--message", "Lanes"]);
    await this.repository.writeAsync("a.txt", "committed\n");
    await this.repository.runGitAsync(["commit", "--quiet", "--all", "-m", "Committed"]);

    return await this.stashIdAsync();
  }
}

describe("StashEntryWriter", () => {
  const files: readonly string[] = ["a.txt", "b.txt", "new.txt"];
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let statuses: StatusReader;
  let snapshots: RefSnapshotReader;
  let journal: Journal;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  let checkpoints: FakeCheckpoints;
  let store: CheckpointStore;
  let git: StashEntryRepository;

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
    runner = new ScriptedRunnerFixture(supervisor.context);
    statuses = new StatusReader(runner, AppDatabases.none);
    snapshots = new RefSnapshotReader(runner, supervisor.context);
    journal = new Journal();
    writes = new WriteRunner(statuses, snapshots, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    checkpoints = new FakeCheckpoints();
    store = new CheckpointStore(() => checkpoints);
    const captured: Map<string, string | null> = new Map();
    checkpoints.onCapture = async () => {
      for (const file of files)
        captured.set(file, existsSync(path.join(repository.folder, file)) ? await readFile(path.join(repository.folder, file), "utf8") : null);
    };
    checkpoints.onRestore = async () => {
      for (const [file, content] of captured)
        await (Object.isNull(content) ? rm(path.join(repository.folder, file), { force: true }) : writeFile(path.join(repository.folder, file), content));
    };
    git = new StashEntryRepository(repository, runner, statuses, snapshots, journal, writes, folders, store);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("applies a stash, keeping it, after a checkpoint of the paths it changes, and its undo takes the files and the index back", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const listed = await git.stashesAsync();

    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    const applied = [await git.statusAsync(), await git.contentAsync("a.txt"), await git.contentAsync("new.txt"), await git.stashesAsync()];
    await git.undoAsync(entry);

    assert.deepEqual(applied, [" M a.txt\n?? new.txt\n", "staged and more\n", "new\n", listed]);
    assert.deepEqual([entry.method, entry.undo, entry.checkpoint, entry.paths, entry.stash, entry.indexBefore === entry.indexAfter, entry.moves],
      [GitNames.stashApplyMethod, UndoMode.StashApply, FakeCheckpoints.id, ["a.txt", "new.txt"], null, true, []]);
    assert.deepEqual(checkpoints.captures.map(t => [t.label, t.folder.path, t.paths]), [["Before applying a stash in Git", folders.top, ["a.txt", "new.txt"]]]);
    assert.deepEqual([await git.statusAsync(), await git.contentAsync("a.txt"), await git.stashesAsync(), journal.read(folders.commonGitFolder).entries.map(t => t.method)],
      ["", "a\n", listed, [GitNames.undoMethod]]);
  });

  test("pops a stash, dropping it once it applied, and its undo takes the files back and stores the stash back with its message", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const listed = await git.stashesAsync();

    const entry = await git.runAsync(GitNames.stashPopMethod, id);
    const popped = [await git.statusAsync(), await git.stashesAsync()];
    await git.undoAsync(entry);

    assert.deepEqual(popped, [" M a.txt\n?? new.txt\n", []]);
    assert.deepEqual([entry.method, entry.undo, entry.stash], [GitNames.stashPopMethod, UndoMode.StashApply, id]);
    assert.deepEqual([await git.statusAsync(), await git.stashesAsync(), listed], ["", listed, [`${id} On main: Lanes`]]);
  });

  test("pops the person's stash by its commit when another stash is pushed while its checkpoint is taken, and keeps the other one listed", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const capture = checkpoints.onCapture;
    checkpoints.onCapture = async () => {
      await capture();
      await repository.writeAsync("a.txt", "agent\n");
      await repository.runGitAsync(["stash", "push", "--quiet", "--message", "Agent"]);
    };

    const entry = await git.runAsync(GitNames.stashPopMethod, id);
    const agent = await git.stashIdAsync();

    assert.deepEqual([await git.statusAsync(), await git.contentAsync("a.txt")], [" M a.txt\n?? new.txt\n", "staged and more\n"]);
    assert.deepEqual([await git.stashesAsync(), entry.stash], [[`${agent} On main: Agent`], id]);
  });

  test("drops a stash below the newest by its commit, and its undo stores it back as the newest with its message", async () => {
    const older = await git.stashChangesAsync("Older");
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["stash", "push", "--quiet", "--include-untracked", "--message", "Newer"]);
    const newer = await git.stashIdAsync();

    const entry = await git.runAsync(GitNames.stashDropMethod, older);
    const dropped = await git.stashesAsync();
    await git.undoAsync(entry);

    assert.deepEqual(dropped, [`${newer} On main: Newer`]);
    assert.deepEqual([entry.undo, entry.stash, entry.checkpoint, entry.paths, entry.indexBefore, checkpoints.captures], [UndoMode.StashDrop, older, null, [], null, []]);
    assert.deepEqual([await git.stashesAsync(), await git.statusAsync()], [[`${older} On main: Older`, `${newer} On main: Newer`], ""]);
  });

  test("undoes a drop from a worktree on another branch, since the stash list is the repository's", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashDropMethod, id);
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "-b", "elsewhere", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);

    await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, entry.id), null);

    assert.deepEqual(await git.stashesAsync(), [`${id} On main: Lanes`]);
  });

  test("leaves a stash that conflicts in conflict with no operation, keeps it on a pop, and its undo takes the conflict back out", async () => {
    const id = await git.conflictAsync();

    const entry = await git.runAsync(GitNames.stashPopMethod, id);
    const status = await statuses.readAsync(folders);
    const conflicted = [status.entries.map(t => [t.path, !Object.isNull(t.conflict)]), status.operation, (await git.stashesAsync()).length];
    await git.undoAsync(entry);

    assert.deepEqual(conflicted, [[["a.txt", true]], null, 1]);
    assert.deepEqual([entry.undo, entry.stash, !Object.isNull(entry.indexBefore), entry.indexAfter], [UndoMode.StashApply, null, true, null]);
    assert.deepEqual([await git.statusAsync(), await git.contentAsync("a.txt"), (await git.stashesAsync()).length], ["", "committed\n", 1]);
  });

  test("refuses applying while a file is in conflict, and refuses undoing any other write until the conflict is gone", async () => {
    const id = await git.conflictAsync();
    const drop = await git.runAsync(GitNames.stashDropMethod, id);
    await repository.runGitAsync(["stash", "store", "--quiet", "--message", "Lanes", id]);
    await git.runAsync(GitNames.stashApplyMethod, id);

    await assert.rejects(git.runAsync(GitNames.stashApplyMethod, id), (error: unknown) => error instanceof PickDuringOperationException && error.gitCode === GitCode.Conflict);
    await assert.rejects(git.undoAsync(drop), (error: unknown) => error instanceof UndoDuringOperationException);
  });

  test("refuses a stash no longer in the list, journaling nothing and changing nothing", async () => {
    const id = await git.stashChangesAsync("Lanes");
    await repository.runGitAsync(["stash", "drop", "--quiet"]);

    for (const method of [GitNames.stashApplyMethod, GitNames.stashPopMethod, GitNames.stashDropMethod])
      await assert.rejects(git.runAsync(method, id), GitRefusals.coded(StashGoneException, FailureCode.Stale));

    assert.deepEqual([await git.statusAsync(), journal.read(folders.commonGitFolder).entries, checkpoints.captures], ["", [], []]);
  });

  test("checkpoints a path the stash changes by the name the folder stores it under when git names it otherwise", async () => {
    const id = await git.stashChangesAsync("Lanes");
    await repository.writeAsync("NEW.txt", "in the way\n");
    await repository.runGitAsync(["config", "core.ignorecase", "true"]);
    const stopped = new Error("Stopped once the checkpoint was asked for.");
    checkpoints.onCapture = () => Promise.reject(stopped);
    const write = new StashEntryWriter(runner, AppDatabases.none, store, GitNames.stashApplyMethod, id);

    await assert.rejects(write.runAsync(folders, await statuses.readAsync(folders)), (error: unknown) => error === stopped);

    assert.deepEqual([checkpoints.captures.map(t => t.paths), checkpoints.held, (await git.stashesAsync()).map(t => t.split(" ")[0])], [[["a.txt", "NEW.txt"]], ["a.txt", "NEW.txt"], [id]]);
  });

  test("applies without the checkpoints module, but then can't undo the apply", async () => {
    const id = await git.stashChangesAsync("Lanes");

    const entry = await git.runAsync(GitNames.stashPopMethod, id, new CheckpointStore(() => null));

    assert.deepEqual([await git.statusAsync(), entry.undo, entry.checkpoint, entry.stash, entry.indexBefore], [" M a.txt\n?? new.txt\n", UndoMode.None, null, null, null]);
  });

  test("applies a stash that changes no path without a checkpoint, but then can't undo the apply", async () => {
    await repository.writeAsync("a.txt", "stashed\n");
    await repository.runGitAsync(["stash", "push", "--quiet", "--message", "Lanes"]);
    runner.answering = ["diff-tree", ""];

    const entry = await git.runAsync(GitNames.stashApplyMethod, await git.stashIdAsync());

    assert.deepEqual([await git.statusAsync(), entry.undo, entry.checkpoint, entry.paths, checkpoints.captures], [" M a.txt\n", UndoMode.None, null, [], []]);
  });

  test("fails with git's output, journaling nothing, when a change in the folder is in the stash's way, and keeps the stash a pop couldn't apply", async () => {
    const id = await git.stashChangesAsync("Lanes");
    await repository.writeAsync("a.txt", "in the way\n");

    await assert.rejects(git.runAsync(GitNames.stashPopMethod, id), (error: unknown) => error instanceof GitFailedException && error.code === FailureCode.Unavailable
      && error.message === "git stash apply failed; its output comes with the failure as untrusted text." && error.output?.source === UntrustedSource.Repository);

    assert.deepEqual([await git.contentAsync("a.txt"), (await git.stashesAsync()).length, journal.read(folders.commonGitFolder).entries], ["in the way\n", 1, []]);
  });

  test("refuses undoing an apply once the index moved after it", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await repository.runGitAsync(["add", "a.txt"]);

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoMovedException);

    assert.equal(await git.statusAsync(), "M  a.txt\n?? new.txt\n");
  });

  test("refuses undoing an apply or a pop once a path it applied changed since, naming it, restoring nothing and keeping its entry", async () => {
    for (const method of [GitNames.stashApplyMethod, GitNames.stashPopMethod]) {
      await repository.runGitAsync(["reset", "--quiet", "--hard"]);
      await repository.runGitAsync(["clean", "--quiet", "-fd"]);
      const id = await git.stashChangesAsync("Lanes");
      const entry = await git.runAsync(method, id);
      await repository.writeAsync("new.txt", "edited after the apply\n");

      await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException && error.code === FailureCode.Stale
        && error.message === "new.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.", method);

      assert.deepEqual([checkpoints.restores.length, await git.contentAsync("new.txt"), await git.contentAsync("a.txt"), journal.find(folders.commonGitFolder, entry.id)?.id],
        [0, "edited after the apply\n", "staged and more\n", entry.id], method);
    }
  });

  test("refuses undoing an apply when a path it applied changes while the checkpoint's preview runs, restoring nothing", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    checkpoints.onPreview = () => repository.writeAsync("a.txt", "edited during the preview\n");

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "a.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.");

    assert.deepEqual([checkpoints.restores.length, await git.contentAsync("a.txt"), journal.find(folders.commonGitFolder, entry.id)?.id], [0, "edited during the preview\n", entry.id]);
  });

  test("refuses undoing an apply once more than one path it applied changed since, naming each", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await repository.writeAsync("a.txt", "edited after the apply\n");
    await repository.writeAsync("new.txt", "edited after the apply\n");

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "a.txt, new.txt changed since the stash was applied, so undoing the apply would lose those changes. Nothing was undone.");

    assert.equal(checkpoints.restores.length, 0);
  });

  test("refuses undoing a conflicted apply once its conflicted path changed since, restoring nothing", async () => {
    const id = await git.conflictAsync();
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await repository.writeAsync("a.txt", "resolved\n");

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "a.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.");

    assert.deepEqual([checkpoints.restores.length, await git.contentAsync("a.txt")], [0, "resolved\n"]);
  });

  test("refuses undoing an apply once a path it applied was renamed by case alone, naming it", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await rename(path.join(repository.folder, "new.txt"), path.join(repository.folder, "NEW.txt"));

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "new.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.");

    assert.deepEqual([checkpoints.restores.length, await git.contentAsync("NEW.txt")], [0, "new\n"]);
  });

  test.skipIf(process.platform === "win32")("refuses undoing an apply once a path it applied became executable, naming it (not on Windows)", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await chmod(path.join(repository.folder, "new.txt"), 0o755);

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "new.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.");

    assert.equal(checkpoints.restores.length, 0);
  });

  test.skipIf(process.platform === "win32")("journals an apply whose path can't be read just after it, and refuses its undo naming that path, even once it reads again (not on Windows)", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const file = path.join(repository.folder, "new.txt");
    runner.finishing = command => {
      if (command.includes("stash apply"))
        chmodSync(file, 0o000);
    };
    cleanUps.add(() => chmod(file, 0o644));

    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    await chmod(file, 0o644);

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "new.txt couldn't be read when the stash was applied, so undoing the apply could lose a change made since. Nothing was undone.");

    assert.deepEqual([entry.method, checkpoints.restores.length, await git.contentAsync("new.txt")], [GitNames.stashApplyMethod, 0, "new\n"]);
  });

  test.skipIf(process.platform === "win32")("refuses undoing an apply when a path it applied can't be read at the undo, naming it (not on Windows)", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    const file = path.join(repository.folder, "new.txt");
    await chmod(file, 0o000);
    cleanUps.add(() => chmod(file, 0o644));

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "new.txt changed since the stash was applied, so undoing the apply would lose that change. Nothing was undone.");

    assert.equal(checkpoints.restores.length, 0);
  });

  test("refuses undoing an apply whose checkpoint noted nothing of what it left, restoring nothing", async () => {
    const id = await git.stashChangesAsync("Lanes");
    class UnnotedWriter extends StashEntryWriter {
      public override async runAsync(where: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
        await super.runAsync(where, status, signal);
        this.checkpoint = new WriteCheckpoint(FakeCheckpoints.id, ["a.txt", "new.txt"]);
      }
    }
    await writes.runAsync(folders, await git.fingerprintAsync(), new UnnotedWriter(runner, AppDatabases.none, store, GitNames.stashApplyMethod, id), null);
    const entry = journal.read(folders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(entry));

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException && error.code === FailureCode.Stale
      && error.message === "What the apply left in its paths was not noted, so undoing it could lose a change made since. Nothing was undone.");

    assert.deepEqual([checkpoints.restores.length, journal.find(folders.commonGitFolder, entry.id)?.id], [0, entry.id]);
  });

  test("journals an apply cancelled once git applied the stash, noting its paths unread, and refuses its undo naming them", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const controller = new AbortController();
    runner.finishing = command => {
      if (command.includes("stash apply"))
        controller.abort();
    };

    await writes.runAsync(folders, await git.fingerprintAsync(), new StashEntryWriter(runner, AppDatabases.none, store, GitNames.stashApplyMethod, id), null, controller.signal);
    runner.finishing = () => {};
    const entry = journal.read(folders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(entry));

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof UndoPathsChangedException
      && error.message === "a.txt, new.txt couldn't be read when the stash was applied, so undoing the apply could lose a change made since. Nothing was undone.");

    assert.deepEqual([entry.method, checkpoints.restores.length, await git.contentAsync("new.txt")], [GitNames.stashApplyMethod, 0, "new\n"]);
  });

  test("stops an apply's undo cancelled before its first check of the applied paths, previewing and restoring nothing and keeping its entry", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    const controller = new AbortController();
    let trees = 0;
    runner.finishing = command => {
      if (command.includes("write-tree") && ++trees === 1)
        controller.abort();
    };

    await assert.rejects(writes.runAsync(folders, await git.fingerprintAsync(), new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, entry.id), null, controller.signal),
      (error: unknown) => error instanceof WriteOutcomeUnknownException);

    assert.deepEqual([trees, checkpoints.previews.length, checkpoints.restores.length, await git.contentAsync("new.txt"), journal.find(folders.commonGitFolder, entry.id)?.id],
      [1, 0, 0, "new\n", entry.id]);
  });

  test("refuses an apply's undo once its checkpoint is gone at the restore, and drops its entry so Undo no longer offers it", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);
    checkpoints.restore = new RestoreResult(RestoreOutcome.CheckpointMissing, null, null);
    checkpoints.onRestore = () => Promise.resolve();

    await assert.rejects(git.undoAsync(entry), GitRefusals.coded(CheckpointGoneException, FailureCode.Refused));

    assert.deepEqual([await git.contentAsync("new.txt"), journal.find(folders.commonGitFolder, entry.id)], ["new\n", null]);
  });

  test("undoes an apply whose paths are as it left them, a conflicted one included", async () => {
    const id = await git.conflictAsync();
    const entry = await git.runAsync(GitNames.stashApplyMethod, id);

    await git.undoAsync(entry);

    assert.deepEqual([checkpoints.restores.length, journal.find(folders.commonGitFolder, entry.id)], [1, null]);
  });

  test("fails a drop git refuses with git's output, journaling nothing", async () => {
    const id = await git.stashChangesAsync("Lanes");
    runner.failing = "stash drop";

    await assert.rejects(git.runAsync(GitNames.stashDropMethod, id), (error: unknown) => error instanceof GitFailedException
      && error.message === "git stash drop failed; its output comes with the failure as untrusted text.");

    assert.deepEqual([(await git.stashesAsync()).length, journal.read(folders.commonGitFolder).entries], [1, []]);
  });

  test("fails an apply whose paths git can't list with git's output, capturing and journaling nothing", async () => {
    const id = await git.stashChangesAsync("Lanes");
    runner.failing = "diff-tree";

    await assert.rejects(git.runAsync(GitNames.stashApplyMethod, id), (error: unknown) => error instanceof GitFailedException
      && error.message === "git diff-tree -r failed; its output comes with the failure as untrusted text.");

    assert.deepEqual([await git.statusAsync(), checkpoints.captures, journal.read(folders.commonGitFolder).entries], ["", [], []]);
  });

  test("fails a drop's undo whose message git can't read with git's output, storing nothing back", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashDropMethod, id);
    runner.failing = `--format=%s ${id}`;

    await assert.rejects(git.undoAsync(entry), (error: unknown) => error instanceof GitFailedException && error.output?.source === UntrustedSource.Repository);

    assert.deepEqual(await git.stashesAsync(), []);
  });

  test("names the dropped stash's commit when an agent asks to undo a drop", async () => {
    const id = await git.stashChangesAsync("Lanes");
    const entry = await git.runAsync(GitNames.stashDropMethod, id);

    const request = await new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, entry.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual([request?.title, request?.details], ["Undo git.stashDrop", [{ label: "Stash", kind: PermissionDetailKind.Code, value: id }]]);
  });

  test("never asks: each is the person's own click", async () => {
    assert.equal(await new StashEntryWriter(runner, AppDatabases.none, store, GitNames.stashApplyMethod, "0".repeat(40)).requestAsync(), null);
  });
});
