/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { CaptureOutcome, CaptureResult } from "@noldova/checkpoints.protocol";
import { FailureCode, FileState, GitNames, GitStatus, StatusEntry, SubmoduleStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CheckpointFailedException } from "../../src/exceptions/checkpoint-failed.exception.ts";
import { DiscardRefusedException } from "../../src/exceptions/discard-refused.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { RestoreRunningException } from "../../src/exceptions/restore-running.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import { StoredNameUnmatchedException } from "../../src/exceptions/stored-name-unmatched.exception.ts";
import { WriteOutcomeUnknownException } from "../../src/exceptions/write-outcome-unknown.exception.ts";
import { StepLog } from "../../src/models/step-log.ts";
import { WriteCheckpoint } from "../../src/models/write-checkpoint.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { RepositoryState } from "../fixtures/repository-state.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

class ManualClock {
  private readonly times: number[];

  public constructor(...times: number[]) {
    this.times = times;
  }

  public now(): number {
    const time = this.times.shift();
    assert.ok(!Object.isUndefined(time));

    return time;
  }
}

describe("DiscardWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;
  const none: CheckpointStore = new CheckpointStore(() => null);
  const unlogged: StepLog = new StepLog(() => 0, () => undefined);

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
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    statuses = new StatusReader(runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readAsync = async (): Promise<RepositoryState> => {
    const folders = await repositories.readAsync(repository.folder);
    return new RepositoryState(folders, await statuses.readAsync(folders));
  };
  const porcelainAsync = async (): Promise<string> => await repository.runGitAsync(["status", "--porcelain=v1", "--untracked-files=all"]);
  const contentAsync = async (file: string): Promise<string> => await readFile(path.join(repository.folder, file), "utf8");
  const isThere = (...parts: string[]): boolean => existsSync(path.join(repository.folder, ...parts));
  const withEntries = (status: GitStatus, entries: readonly StatusEntry[]): GitStatus =>
    new GitStatus(status.branch, status.head, status.upstream, entries, status.truncated, status.fingerprint, status.operation, status.remote);
  const refused = (file: string) => (error: unknown): boolean => error instanceof DiscardRefusedException && error.code === FailureCode.Refused
    && error.message === `${file} has no change in the working folder that a discard can put back: it is unchanged, conflicted or a submodule. Read the status again.`;
  const failed = (command: string) => (error: unknown): boolean => error instanceof GitFailedException && error.code === FailureCode.Unavailable
    && error.message === `git ${command} failed; its output comes with the failure as untrusted text.` && error.output?.source === UntrustedSource.Repository;

  test("is the person's own click: it never asks, and without the checkpoints module it takes no checkpoint and can't be undone", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const write = new DiscardWriter(runner, ["a.txt"], none, unlogged);

    await write.runAsync(folders, status);

    assert.deepEqual([write.method, write.undo, write.checkpoint, await write.requestAsync()], [GitNames.discardMethod, UndoMode.None, null, null]);
  });

  test("takes a checkpoint of the working folder before git discards anything, so the journal can undo it from there", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const checkpoints = new FakeCheckpoints();
    const seen: string[] = [];
    checkpoints.onCapture = async () => {
      seen.push(await contentAsync("a.txt"));
    };
    const write = new DiscardWriter(runner, ["a.txt"], new CheckpointStore(() => checkpoints), unlogged);
    const before = write.undo;

    await write.runAsync(folders, status);

    assert.deepEqual([before, write.undo, write.checkpoint, seen, checkpoints.captures.map(t => [t.label, t.folder.path, t.paths])],
      [UndoMode.None, UndoMode.Checkpoint, new WriteCheckpoint(FakeCheckpoints.id, ["a.txt"]), ["edited\n"], [["Before discarding 1 file in Git", folders.top, ["a.txt"]]]]);
    assert.equal(await contentAsync("a.txt"), "a\n");
  });

  test("discards nothing when the checkpoint before it can't be taken", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    await repository.writeAsync("new.txt", "new\n");
    const { folders, status } = await readAsync();
    const checkpoints = new FakeCheckpoints();
    checkpoints.capture = new CaptureResult(CaptureOutcome.HeldUp, null, null, null);
    const write = new DiscardWriter(runner, ["a.txt", "new.txt"], new CheckpointStore(() => checkpoints), unlogged);

    await assert.rejects(write.runAsync(folders, status), (error: unknown) => error instanceof CheckpointFailedException
      && error.message === "The checkpoint before this change couldn't be taken, so nothing was changed. A restore of this folder is running: try again once it's done.");

    assert.deepEqual([write.undo, write.checkpoint, await contentAsync("a.txt"), isThere("new.txt")], [UndoMode.None, null, "edited\n", true]);
  });

  test("discards in a working folder too large to checkpoint whole, its checkpoint holding only the paths it discards", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    await repository.writeAsync("new.txt", "new\n");
    const { folders, status } = await readAsync();
    const checkpoints = new FakeCheckpoints();
    checkpoints.refusesWholeFolder = true;
    const write = new DiscardWriter(runner, ["a.txt", "new.txt"], new CheckpointStore(() => checkpoints), unlogged);

    await write.runAsync(folders, status);

    assert.deepEqual([write.checkpoint, checkpoints.captures.map(t => t.paths), await contentAsync("a.txt"), isThere("new.txt")],
      [new WriteCheckpoint(FakeCheckpoints.id, ["a.txt", "new.txt"]), [["a.txt", "new.txt"]], "a\n", false]);
  });

  test("checkpoints each file by the name the folder stores it under when git names it otherwise, so the checkpoint holds it", async () => {
    const composed = "café.txt".normalize("NFC");
    const decomposed = composed.normalize("NFD");
    await repository.writeAsync(composed, "cafe\n");
    await repository.writeAsync("Readme.md", "readme\n");
    await repository.runGitAsync(["add", composed, "Readme.md"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "names"]);
    await rm(path.join(repository.folder, composed));
    await repository.writeAsync(decomposed, "edited\n");
    await rename(path.join(repository.folder, "Readme.md"), path.join(repository.folder, "README.md"));
    await repository.writeAsync("README.md", "edited\n");
    await repository.runGitAsync(["config", "core.ignorecase", "true"]);
    await repository.runGitAsync(["config", "core.precomposeUnicode", "true"]);
    const { folders, status } = await readAsync();
    const asGitNamesThem = withEntries(status, [composed, "Readme.md"].map(t => new StatusEntry(t, undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null)));
    const checkpoints = new FakeCheckpoints();
    const write = new DiscardWriter(runner, [composed, "Readme.md"], new CheckpointStore(() => checkpoints), unlogged);

    await write.runAsync(folders, asGitNamesThem);

    assert.deepEqual([checkpoints.captures.map(t => t.paths), checkpoints.held, write.checkpoint],
      [[[decomposed, "README.md"]], [decomposed, "README.md"], new WriteCheckpoint(FakeCheckpoints.id, [decomposed, "README.md"])]);
  });

  test("keeps git's name for a deleted file when the repository doesn't set git to precompose names, so another spelling stored beside it isn't taken for it", async () => {
    const composed = "café.txt".normalize("NFC");
    const decomposed = composed.normalize("NFD");
    await repository.writeAsync(composed, "cafe\n");
    await repository.runGitAsync(["add", composed]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "name"]);
    await rm(path.join(repository.folder, composed));
    await repository.writeAsync(decomposed, "other\n");
    await repository.runGitAsync(["config", "core.precomposeUnicode", "true"]);
    await repository.runGitAsync(["config", "--unset", "core.precomposeUnicode"]);
    const { folders, status } = await readAsync();
    const deleted = withEntries(status, [new StatusEntry(composed, undefined, null, undefined, FileState.Unmodified, FileState.Deleted, null, null, null, null)]);
    const checkpoints = new FakeCheckpoints();
    const write = new DiscardWriter(runner, [composed], new CheckpointStore(() => checkpoints), unlogged);

    await write.runAsync(folders, deleted);

    assert.deepEqual([checkpoints.captures.map(t => t.paths), checkpoints.held], [[[composed]], []]);
  });

  test("refuses, before anything runs, a path git lists as in the working folder that no name stored there matches", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const ghost = withEntries(status, [new StatusEntry("ghost.txt", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null)]);
    const checkpoints = new FakeCheckpoints();
    const write = new DiscardWriter(runner, ["ghost.txt", "a.txt"], new CheckpointStore(() => checkpoints), unlogged);

    await assert.rejects(write.runAsync(folders, withEntries(ghost, [...ghost.entries, ...status.entries])), (error: unknown) => error instanceof StoredNameUnmatchedException
      && error.code === FailureCode.Refused && error.message.startsWith("ghost.txt isn't stored in the folder under one name that matches it"));

    assert.deepEqual([checkpoints.captures, write.checkpoint, await contentAsync("a.txt")], [[], null, "edited\n"]);
  });

  test.skipIf(process.platform === "darwin")("refuses a path two stored names match once case and composition are ignored, where the file system keeps both (not on macOS)", async () => {
    const upper = "Café.txt".normalize("NFC");
    const decomposed = "café.txt".normalize("NFD");
    const asGitNamesIt = "café.txt".normalize("NFC");
    await repository.writeAsync(upper, "upper\n");
    await repository.writeAsync(decomposed, "decomposed\n");
    await repository.runGitAsync(["config", "core.ignorecase", "true"]);
    await repository.runGitAsync(["config", "core.precomposeUnicode", "true"]);
    const { folders, status } = await readAsync();
    const listed = withEntries(status, [new StatusEntry(asGitNamesIt, undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null)]);
    const checkpoints = new FakeCheckpoints();
    const write = new DiscardWriter(runner, [asGitNamesIt], new CheckpointStore(() => checkpoints), unlogged);

    await assert.rejects(write.runAsync(folders, listed), StoredNameUnmatchedException);

    assert.deepEqual([checkpoints.captures, await contentAsync(upper), await contentAsync(decomposed)], [[], "upper\n", "decomposed\n"]);
  });

  test("checkpoints a path through a folder stored in another case, and keeps git's name for a path through a file that replaced its folder", async () => {
    await mkdir(path.join(repository.folder, "Docs"));
    await repository.writeAsync(path.join("Docs", "guide.md"), "guide\n");
    await repository.writeAsync("notes", "now a file\n");
    await repository.runGitAsync(["config", "core.ignorecase", "true"]);
    const { folders, status } = await readAsync();
    const listed = withEntries(status, [
      new StatusEntry("docs/guide.md", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null),
      new StatusEntry("notes/a.md", undefined, null, undefined, FileState.Unmodified, FileState.Deleted, null, null, null, null)
    ]);
    const checkpoints = new FakeCheckpoints();
    checkpoints.onCapture = async () => {
      throw new Error("Captured.");
    };
    const write = new DiscardWriter(runner, ["docs/guide.md", "notes/a.md"], new CheckpointStore(() => checkpoints), unlogged);

    await assert.rejects(write.runAsync(folders, listed), /Captured\./v);

    assert.deepEqual([checkpoints.captures.map(t => t.paths), checkpoints.held], [[["Docs/guide.md", "notes/a.md"]], ["Docs/guide.md"]]);
  });

  test("fails with git's output, before anything runs, when git can't read whether names ignore case", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    await repository.runGitAsync(["config", "core.ignorecase", "maybe"]);
    const checkpoints = new FakeCheckpoints();
    const write = new DiscardWriter(runner, ["a.txt"], new CheckpointStore(() => checkpoints), unlogged);

    await assert.rejects(write.runAsync(folders, status), failed("config"));

    assert.deepEqual([checkpoints.captures, await contentAsync("a.txt")], [[], "edited\n"]);
  });

  test("discards without a checkpoint, so it can't be undone, when the checkpoints module goes away before its capture", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const checkpoints = new FakeCheckpoints();
    const found: FakeCheckpoints[] = [checkpoints];
    const write = new DiscardWriter(runner, ["a.txt"], new CheckpointStore(() => found.shift() ?? null), unlogged);

    await write.runAsync(folders, status);

    assert.deepEqual([write.checkpoint, write.undo, checkpoints.captures, await contentAsync("a.txt")], [null, UndoMode.None, [], "a\n"]);
  });

  test("puts a tracked file back to its staged content, keeping what is staged, and brings back a deleted one", async () => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "b"]);
    await repository.runGitAsync(["rm", "--quiet", "b.txt"]);
    await repository.runGitAsync(["reset", "--quiet", "--", "b.txt"]);
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "staged and then edited\n");
    const { folders, status } = await readAsync();
    const write = new DiscardWriter(runner, ["a.txt", "b.txt"], none, unlogged);

    write.refuse(status);
    await write.runAsync(folders, status);

    assert.deepEqual([await porcelainAsync(), await contentAsync("a.txt"), await contentAsync("b.txt")], ["M  a.txt\n", "staged\n", "b\n"]);
  });

  test("removes an untracked file and an untracked folder with what is in it, leaving ignored files and other changes", async () => {
    await repository.writeAsync(".gitignore", "*.log\n");
    await repository.runGitAsync(["add", ".gitignore"]);
    await repository.writeAsync("new.txt", "new\n");
    await mkdir(path.join(repository.folder, "folder"));
    await repository.writeAsync(path.join("folder", "inner.txt"), "inner\n");
    await repository.writeAsync(path.join("folder", "kept.log"), "ignored\n");
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const paths = status.entries.filter(t => t.index === FileState.Untracked).map(t => t.path);
    const write = new DiscardWriter(runner, paths, none, unlogged);

    write.refuse(status);
    await write.runAsync(folders, status);

    assert.deepEqual([paths.length > 0, isThere("new.txt"), isThere("folder", "inner.txt"), isThere("folder", "kept.log"), await porcelainAsync()],
      [true, false, false, true, "A  .gitignore\n M a.txt\n"]);
  });

  test("refuses, before anything runs, a path the status doesn't list, a staged-only one and a submodule", async () => {
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    const { status } = await readAsync();
    const submodule = new StatusEntry("module", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, new SubmoduleStatus(false, true, false), null, null);

    assert.throws(() => new DiscardWriter(runner, ["missing.txt"], none, unlogged).refuse(status), refused("missing.txt"));
    assert.throws(() => new DiscardWriter(runner, ["a.txt"], none, unlogged).refuse(status), refused("a.txt"));
    assert.throws(() => new DiscardWriter(runner, ["module"], none, unlogged).refuse(withEntries(status, [submodule])), refused("module"));
    assert.equal(await contentAsync("a.txt"), "staged\n");
  });

  test("fails with git's output when git can't discard, for a tracked and an untracked path", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const { folders, status } = await readAsync();
    const gone = withEntries(status, [new StatusEntry("gone.txt", undefined, null, undefined, FileState.Untracked, FileState.Untracked, null, null, null, null)]);

    await assert.rejects(new DiscardWriter(runner, ["missing.txt"], none, unlogged).runAsync(folders, status), failed("restore --worktree"));
    await repository.runGitAsync(["config", "core.bare", "true"]);
    await assert.rejects(new DiscardWriter(runner, ["gone.txt"], none, unlogged).runAsync(folders, gone), failed("clean --force"));
  });

  describe("its step log", () => {
    let lines: string[];
    let writes: WriteRunner;

    const stepsOf = (...times: number[]): StepLog => {
      const clock = new ManualClock(...times);

      return new StepLog(() => clock.now(), line => lines.push(line));
    };

    beforeEach(() => {
      lines = [];
      writes = new WriteRunner(statuses, new RefSnapshotReader(runner), new Journal(), () => undefined, () => undefined, () => false, WriteWorks.unreported());
    });

    test("writes one line naming each step and its time, with the number of paths and never a path", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      await repository.writeAsync("new.txt", "new\n");
      const { folders, status } = await readAsync();
      const write = new DiscardWriter(runner, ["a.txt", "new.txt"], new CheckpointStore(() => new FakeCheckpoints()), stepsOf(0, 120, 120, 123, 123, 1023, 1023, 1063, 1063, 1070));

      await writes.runAsync(folders, status.fingerprint, write, null);

      assert.deepEqual([lines, await porcelainAsync()], [["Discard of 2 paths: status 120 ms, names 3 ms, capture 900 ms, restore 40 ms, clean 7 ms."], ""]);
    });

    test("still times a step that fails, ending the line with it", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      const { folders, status } = await readAsync();
      const checkpoints = new FakeCheckpoints();
      checkpoints.capture = new CaptureResult(CaptureOutcome.HeldUp, null, null, null);
      const write = new DiscardWriter(runner, ["a.txt"], new CheckpointStore(() => checkpoints), stepsOf(0, 15, 15, 17, 17, 2017));

      await assert.rejects(writes.runAsync(folders, status.fingerprint, write, null), CheckpointFailedException);

      assert.deepEqual(lines, ["Discard of 1 path: status 15 ms, names 2 ms, capture 2000 ms."]);
    });

    test("still times a step that is stopped, ending the line with it", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      const { folders, status } = await readAsync();
      const stop = new AbortController();
      const checkpoints = new FakeCheckpoints();
      checkpoints.onCapture = async () => stop.abort();
      const write = new DiscardWriter(runner, ["a.txt"], new CheckpointStore(() => checkpoints), stepsOf(0, 5, 5, 6, 6, 56));

      await assert.rejects(writes.runAsync(folders, status.fingerprint, write, null, stop.signal), WriteOutcomeUnknownException);

      assert.deepEqual([lines, await contentAsync("a.txt")], [["Discard of 1 path: status 5 ms, names 1 ms, capture 50 ms."], "edited\n"]);
    });

    test("counts the paths a discard of every change resolves to", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      await repository.writeAsync("new.txt", "new\n");
      const { folders, status } = await readAsync();
      const write = new DiscardWriter(runner, [], none, stepsOf(0, 10, 10, 30, 30, 34), true);

      await writes.runAsync(folders, status.fingerprint, write, null);

      assert.deepEqual([lines, await porcelainAsync()], [["Discard of 2 paths: status 10 ms, restore 20 ms, clean 4 ms."], ""]);
    });

    test("names a discard of every change as such when its call ends before the paths resolve", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      const { folders } = await readAsync();
      const write = new DiscardWriter(runner, [], none, stepsOf(0, 8), true);

      await assert.rejects(writes.runAsync(folders, "moved", write, null), StatusMovedException);

      assert.deepEqual([lines, await contentAsync("a.txt")], [["Discard of every change: status 8 ms."], "edited\n"]);
    });

    test("writes no line for a discard refused before its first step", async () => {
      await repository.writeAsync("a.txt", "edited\n");
      const { folders, status } = await readAsync();
      const restoring = new WriteRunner(statuses, new RefSnapshotReader(runner), new Journal(), () => undefined, () => undefined, () => true, WriteWorks.unreported());

      await assert.rejects(restoring.runAsync(folders, status.fingerprint, new DiscardWriter(runner, ["a.txt"], none, stepsOf()), null), RestoreRunningException);

      assert.deepEqual(lines, []);
    });
  });
});
