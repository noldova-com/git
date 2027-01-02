/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { DiffScope, DiffScopeKind, GitChangeParams, GitNames, type GitStatus, ResetMode } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FileChangedException } from "../../src/exceptions/file-changed.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { ChosenRef } from "../../src/models/chosen-ref.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { BranchAtWriter } from "../../src/services/branch-at.writer.ts";
import { ChangeWriter } from "../../src/services/change.writer.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { CommitWriter } from "../../src/services/commit.writer.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import type { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RefWriter } from "../../src/services/ref.writer.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { ResetWriter } from "../../src/services/reset.writer.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StashEntryWriter } from "../../src/services/stash-entry.writer.ts";
import { StatusFingerprint } from "../../src/services/status-fingerprint.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

describe("A write while other files keep changing", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let desktop: DesktopFixture;
  let runner: ProgramRunner;
  let statuses: StatusReader;
  let journal: Journal;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  let hooks: HooksReader;
  const cleanUps: CleanUps = new CleanUps();

  const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();
  const stage = (shown: GitStatus, ...paths: string[]): IGitWrite =>
    new StageWriter(runner, hooks, new FilterOptionsReader(runner), paths, paths.length === 0, null, undefined, null, StatusFingerprint.listedIn(shown.fingerprint));
  const unstage = (shown: GitStatus, ...paths: string[]): IGitWrite => new UnstageWriter(runner, hooks, paths, false, null, StatusFingerprint.listedIn(shown.fingerprint));
  const commit = (message: string): IGitWrite => new CommitWriter(runner, hooks, message);
  const runAsync = async (shown: GitStatus, write: IGitWrite): Promise<void> => await writes.runAsync(folders, shown.fingerprint, write, null);
  const undoAsync = async (): Promise<void> => await runAsync(await statuses.readAsync(folders),
    new UndoWriter(runner, AppDatabases.none, new RefSnapshotReader(runner, desktop.context), journal, new CheckpointStore(() => null), journal.read(folders.commonGitFolder).entries.at(-1)?.id ?? ""));
  const stagedAsync = async (): Promise<string> => await gitAsync("diff", "--cached", "--name-only");

  // Saves other files over and over, and makes and removes new ones, until the work is done.
  const whileSavingAsync = async (workAsync: () => Promise<void>): Promise<number> => {
    let isDone = false;
    let saves = 0;
    const saveAsync = async (): Promise<void> => {
      while (!isDone) {
        await repository.writeAsync("busy.txt", `${String(saves)}\n`.repeat(saves % 50 + 1));
        const made = path.join(repository.folder, "made", `${String(saves % 7)}.txt`);
        await writeFile(made, "made\n");
        await unlink(made);
        saves++;
      }
    };
    await mkdir(path.join(repository.folder, "made"));
    // Both end before the folder is removed, also when one of them fails.
    const ended = await Promise.allSettled([saveAsync(), workAsync().finally(() => {
      isDone = true;
    })]);
    const errors: readonly unknown[] = ended.flatMap((t): readonly unknown[] => t.status === "rejected" ? [t.reason] : []);
    if (errors.length > 0)
      throw new AggregateError(errors, `While saving: ${errors.map(String).join("; ")}`);
    return saves;
  };

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
    for (const file of ["b.txt", "busy.txt"])
      await template.writeAsync(file, "first\n");
    await template.runGitAsync(["add", "."]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Add more"]);
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    desktop = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => desktop.disposeAsync());
    await gitAsync("update-index", "--refresh");
    await repository.writeAsync("a.txt", "changed\n");
    await repository.writeAsync("b.txt", "changed\n");
    runner = new ScriptedRunnerFixture(desktop.context);
    hooks = new HooksReader(runner, AppDatabases.none);
    statuses = new StatusReader(runner, AppDatabases.none);
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    journal = new Journal();
    writes = new WriteRunner(statuses, new RefSnapshotReader(runner, desktop.context), journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("stages, unstages and commits while a program keeps saving, and undoes the commit alone", async () => {
    const start = await gitAsync("rev-parse", "HEAD");
    const seen: string[] = [];

    // As a list is read before its counts: git can't always count the lines of a file that is being written.
    const saves = await whileSavingAsync(async () => {
      const shown = await statuses.readUncountedAsync(folders);
      await runAsync(shown, stage(shown, "a.txt", "b.txt"));
      seen.push(await stagedAsync());
      const staged = await statuses.readUncountedAsync(folders);
      await runAsync(staged, unstage(staged, "b.txt"));
      seen.push(await stagedAsync());
      await runAsync(await statuses.readUncountedAsync(folders), commit("While saving"));
    });

    assert.ok(saves > 0);
    assert.deepEqual([...seen, await gitAsync("log", "-1", "--format=%s %P"), await gitAsync("show", "--format=", "--name-only", "HEAD")], ["a.txt\nb.txt", "a.txt", `While saving ${start}`, "a.txt"]);
    await undoAsync();
    assert.deepEqual([await gitAsync("rev-parse", "HEAD"), await stagedAsync()], [start, "a.txt"]);
  });

  test.each([["a stage", (t: GitStatus) => stage(t, "a.txt")], ["an unstage", (t: GitStatus) => unstage(t, "b.txt")], ["a commit", (_: GitStatus) => commit("Later")]] as const)(
    "takes another file's save, and newer content of its own, for no reason to refuse %s", async (_, write) => {
      await gitAsync("add", "b.txt");
      const shown = await statuses.readAsync(folders);
      await repository.writeAsync("busy.txt", "saved\n");
      await repository.writeAsync("new.txt", "new\n");
      await repository.writeAsync("a.txt", "newer\n");

      await runAsync(shown, write(shown));

      assert.equal(journal.read(folders.commonGitFolder).entries.length, 1);
    });

  test.each([["a stage", (t: GitStatus) => stage(t, "a.txt"), true], ["an unstage", (t: GitStatus) => unstage(t, "b.txt"), true], ["a commit", (_: GitStatus) => commit("Later"), false]] as const)(
    "goes on with %s when another file is staged meanwhile, unless it takes that in, and its undo leaves that one staged", async (_, write, goesOn) => {
      await gitAsync("add", "b.txt");
      const shown = await statuses.readAsync(folders);
      await repository.writeAsync("busy.txt", "staged\n");
      await gitAsync("add", "busy.txt");
      const before = await gitAsync("ls-files", "--stage");

      const running = runAsync(shown, write(shown));

      await (goesOn ? running : assert.rejects(running, StatusMovedException));
      assert.match(await stagedAsync(), /busy\.txt/v);
      assert.equal(await gitAsync("ls-files", "--stage") !== before, goesOn);
      if (goesOn)
        await undoAsync();
      assert.equal(await gitAsync("ls-files", "--stage"), before);
    });

  test.each([[GitNames.stageMethod, (t: GitStatus) => stage(t, "a.txt")], [GitNames.unstageMethod, (t: GitStatus) => unstage(t, "b.txt")], [GitNames.commitMethod, (_: GitStatus) => commit("Later")]] as const)(
    "refuses %s once what it replaces or takes in, the branch or the commit moved", async (_, write) => {
      await gitAsync("add", "a.txt", "b.txt");
      await repository.writeAsync("a.txt", "second\n");
      const moves: readonly (() => Promise<unknown>)[] = [
        async () => {
          await repository.writeAsync("a.txt", "third\n");
          await repository.writeAsync("b.txt", "third\n");
          await gitAsync("add", "a.txt", "b.txt");
          await repository.writeAsync("a.txt", "fourth\n");
        },
        async () => {
          await gitAsync("branch", "--force", "aside");
          await gitAsync("symbolic-ref", "HEAD", "refs/heads/aside");
        },
        async () => await gitAsync("update-ref", "HEAD", await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Moved"))
      ];
      for (const moveAsync of moves) {
        const shown = await statuses.readAsync(folders);
        await moveAsync();
        const before = await gitAsync("ls-files", "--stage");

        await assert.rejects(runAsync(shown, write(shown)), StatusMovedException);

        assert.equal(await gitAsync("ls-files", "--stage"), before);
      }
    });

  test.each([["all the files", []], ["a folder", ["src"]]] as const)("stages %s as the list showed them, each as it is by then, and leaves out the ones that came later", async (_, paths) => {
    await mkdir(path.join(repository.folder, "src"));
    for (const [file, text] of [["src/one.txt", "one\n"], ["src/two.txt", "two\n"], ["src/gone.txt", "gone\n"]] as const)
      await repository.writeAsync(file, text);
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync("src/one.txt", "newer\n");
    await repository.writeAsync("src/late.txt", "late\n");
    await repository.writeAsync("busy.txt", "late\n");
    await unlink(path.join(repository.folder, "src", "gone.txt"));
    await gitAsync("add", "src/two.txt");

    await runAsync(shown, stage(shown, ...paths));

    assert.equal(await stagedAsync(), [...paths.length === 0 ? ["a.txt", "b.txt"] : [], "src/one.txt", "src/two.txt"].join("\n"));
    assert.equal(await gitAsync("show", ":src/one.txt"), "newer");
  });

  test("refuses to stage all once the list that was shown is forgotten and another file changed, and not while nothing did", async () => {
    const shown = await statuses.readAsync(folders);
    const stageForgotten = (): IGitWrite => new StageWriter(runner, hooks, new FilterOptionsReader(runner), [], true);
    await repository.writeAsync("busy.txt", "late\n");

    await assert.rejects(runAsync(shown, stageForgotten()), StatusMovedException);
    assert.equal(await stagedAsync(), "");

    await runAsync(await statuses.readAsync(folders), stageForgotten());
    assert.equal(await stagedAsync(), "a.txt\nb.txt\nbusy.txt");
  });

  test("refuses to unstage once the list that was shown is forgotten and another file changed", async () => {
    await gitAsync("add", "b.txt");
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync("busy.txt", "late\n");

    await assert.rejects(runAsync(shown, new UnstageWriter(runner, hooks, ["b.txt"])), StatusMovedException);

    assert.equal(await stagedAsync(), "b.txt");
  });

  const others: readonly (readonly [string, string, () => Promise<IGitWrite>])[] = [
    ["a stage of lines", "a.txt", async () => {
      const { files } = await new DiffReader(runner).readAsync(repository.folder, new DiffScope(DiffScopeKind.Worktree), ["a.txt"]);
      return new LinesWriter(runner, new FilterOptionsReader(runner), "a.txt", [0, 1], files.flatMap(t => t.hunks), false);
    }],
    ["a stage of a change", "a.txt", () => Promise.resolve(new ChangeWriter(runner, AppDatabases.none, new FilterOptionsReader(runner),
      new GitChangeParams(repository.folder, "a.txt", 0, 1, 0, 1, "a\n", "changed\n", "f1"), false))],
    ["a branch's deletion", "", async () => {
      await gitAsync("branch", "topic");
      return new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], Resources.branchCommand, null,
        new ChosenRef("refs/heads/topic", await gitAsync("rev-parse", "topic")));
    }],
    ["a new branch at a commit", "", async () => new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD"))],
    ["a stash's drop", "", async () => {
      await gitAsync("update-ref", "--create-reflog", "refs/stash", await gitAsync("stash", "create"));
      return new StashEntryWriter(runner, AppDatabases.none, new CheckpointStore(() => null), GitNames.stashDropMethod, await gitAsync("rev-parse", "refs/stash"));
    }],
    ["an undo of the last commit", "", () => Promise.resolve(new ResetWriter(runner, ResetMode.Soft, null))],
    ["a reset that only moves the branch", "", async () => new ResetWriter(runner, ResetMode.Soft, await gitAsync("rev-parse", "HEAD^"))],
    ["a reset that keeps the changes", "", async () => new ResetWriter(runner, ResetMode.Mixed, await gitAsync("rev-parse", "HEAD^"))]
  ];

  test.each(others)("takes another file's save for no reason to refuse %s", async (_, __, createAsync) => {
    const write = await createAsync();
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync("busy.txt", "saved\n");

    await runAsync(shown, write);

    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => t.method), [write.method]);
    assert.equal(await readFile(path.join(repository.folder, "busy.txt"), "utf8"), "saved\n");
  });

  test.each(others.filter(([, file]) => file !== ""))("still refuses %s of a file that no longer holds what was shown", async (_, file, createAsync) => {
    const write = await createAsync();
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync(file, "newer\n");

    await assert.rejects(runAsync(shown, write), FileChangedException);

    assert.equal(await stagedAsync(), "");
  });

  test("still refuses a reset that changes the files once another file changed", async () => {
    const start = await gitAsync("rev-parse", "HEAD");
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync("new.txt", "saved\n");

    await assert.rejects(runAsync(shown, new ResetWriter(runner, ResetMode.Keep, await gitAsync("rev-parse", "HEAD^"))), StatusMovedException);

    assert.equal(await gitAsync("rev-parse", "HEAD"), start);
  });

  test("still refuses an applied stash once another file changed", async () => {
    await gitAsync("update-ref", "--create-reflog", "refs/stash", await gitAsync("stash", "create"));
    const shown = await statuses.readAsync(folders);
    await repository.writeAsync("busy.txt", "saved\n");

    await assert.rejects(runAsync(shown, new StashEntryWriter(runner, AppDatabases.none, new CheckpointStore(() => null), GitNames.stashApplyMethod, await gitAsync("rev-parse", "refs/stash"))),
      StatusMovedException);
  });
});
