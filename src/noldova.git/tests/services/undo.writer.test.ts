/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { PreviewOutcome, PreviewResult, RestoreOutcome, RestoreResult } from "@noldova/checkpoints.protocol";
import { PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FailureCode, GitNames, type GitJournalEntry, RebaseAction, RebaseStep, ResetMode, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { CheckpointFailedException } from "../../src/exceptions/checkpoint-failed.exception.ts";
import { CheckpointGoneException } from "../../src/exceptions/checkpoint-gone.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { ProgramTimedOutException } from "../../src/exceptions/program-timed-out.exception.ts";
import { UndoDuringOperationException } from "../../src/exceptions/undo-during-operation.exception.ts";
import { UndoMovedException } from "../../src/exceptions/undo-moved.exception.ts";
import { UndoPathsChangedException } from "../../src/exceptions/undo-paths-changed.exception.ts";
import { UndoNotPossibleException } from "../../src/exceptions/undo-not-possible.exception.ts";
import { UndoBranchCheckedOutException } from "../../src/exceptions/undo-branch-checked-out.exception.ts";
import { UndoOtherWorktreeException } from "../../src/exceptions/undo-other-worktree.exception.ts";
import { UndoSettingsKeptException } from "../../src/exceptions/undo-settings-kept.exception.ts";
import { UndoUnknownException } from "../../src/exceptions/undo-unknown.exception.ts";
import { WriteOutcomeUnknownException } from "../../src/exceptions/write-outcome-unknown.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { RefSnapshot } from "../../src/models/ref-snapshot.ts";
import { StepLog } from "../../src/models/step-log.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { BranchAtWriter } from "../../src/services/branch-at.writer.ts";
import { BranchCreateWriter } from "../../src/services/branch-create.writer.ts";
import { BranchSwitchWriter } from "../../src/services/branch-switch.writer.ts";
import { CheckoutRisksReader } from "../../src/services/checkout-risks.reader.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { CommitWriter } from "../../src/services/commit.writer.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { PickWriter } from "../../src/services/pick.writer.ts";
import { RebaseWriter } from "../../src/services/rebase.writer.ts";
import { RefWriter } from "../../src/services/ref.writer.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { ResetWriter } from "../../src/services/reset.writer.ts";
import { SessionBranches } from "../../src/services/session-branches.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

describe("UndoWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let statuses: StatusReader;
  let snapshots: RefSnapshotReader;
  let hooks: HooksReader;
  let filters: FilterOptionsReader;
  let journal: Journal;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  let checkpoints: FakeCheckpoints | null;
  const store: CheckpointStore = new CheckpointStore(() => checkpoints);
  const unlogged: StepLog = new StepLog(() => 0, () => undefined);

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    await template.runGitAsync(["switch", "--quiet", "--create", "side"]);
    await template.writeAsync("b.txt", "side\n");
    await template.runGitAsync(["add", "b.txt"]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
    await template.writeAsync("a.txt", "side a\n");
    await template.runGitAsync(["commit", "--quiet", "-am", "Change a on side"]);
    await template.runGitAsync(["switch", "--quiet", "main"]);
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
    statuses = new StatusReader(runner);
    snapshots = new RefSnapshotReader(runner);
    hooks = new HooksReader(runner);
    filters = new FilterOptionsReader(runner);
    journal = new Journal();
    checkpoints = new FakeCheckpoints();
    writes = new WriteRunner(statuses, snapshots, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const idOf = async (revision: string): Promise<string> => (await repository.runGitAsync(["rev-parse", revision])).trim();
  const statusOf = async (): Promise<string> => await repository.runGitAsync(["status", "--porcelain=v1"]);
  const branchOf = async (): Promise<string> => (await repository.runGitAsync(["branch", "--show-current"])).trim();
  const writeAsync = async (write: IGitWrite): Promise<GitJournalEntry> => {
    await writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, write, null);
    const entries = journal.read(folders.commonGitFolder).entries;
    const entry = entries.at(-1);
    assert.ok(!Object.isUndefined(entry));
    return entry;
  };
  const undoAsync = async (entry: GitJournalEntry): Promise<void> => {
    await writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, entry.id), null);
  };
  const refusedAsync = async (running: Promise<void>, type: abstract new (...args: never[]) => GitFailureException, code: FailureCode): Promise<void> => {
    await assert.rejects(running, (error: unknown) => error instanceof type && error.code === code);
  };
  const commitAsync = async (file: string): Promise<GitJournalEntry> => {
    await repository.writeAsync(file, `${file}\n`);
    await repository.runGitAsync(["add", file]);
    return await writeAsync(new CommitWriter(runner, hooks, `Add ${file}`));
  };

  test("undoes a commit by moving the branch back with its changes still staged, and calls a second undo of the same entry unknown", async () => {
    const first = await idOf("HEAD");
    const commit = await commitAsync("c.txt");

    await undoAsync(commit);

    assert.deepEqual([await idOf("HEAD"), await statusOf()], [first, "A  c.txt\n"]);
    await refusedAsync(undoAsync(commit), UndoUnknownException, FailureCode.Stale);
  });

  test("undoes staging by putting the index's tree back, and refuses once the index has changed since", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    const stage = await writeAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
    assert.equal(stage.undo, UndoMode.Index);

    await undoAsync(stage);
    assert.equal(await statusOf(), " M a.txt\n");

    const again = await writeAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
    await repository.writeAsync("c.txt", "c\n");
    await repository.runGitAsync(["add", "c.txt"]);
    await assert.rejects(undoAsync(again), (error: unknown) => error instanceof UndoMovedException && error.code === FailureCode.Stale
      && error.message === "What is staged has changed since the write, so undoing it would lose that change. Nothing was undone: look at Staged in the Git view, and stage or unstage it back yourself if you still want to.");
  });

  test("undoes a branch made and switched to by switching back and deleting it, and a branch made at a commit by deleting it", async () => {
    const created = await writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    assert.equal(await branchOf(), "feature");

    await undoAsync(created);
    assert.equal(await branchOf(), "main");
    assert.equal(await repository.runGitAsync(["branch", "--list", "feature"]), "");

    const at = await writeAsync(new BranchAtWriter(runner, "at-side", await idOf("side")));
    await undoAsync(at);
    assert.equal(await repository.runGitAsync(["branch", "--list", "at-side"]), "");
  });

  const settingsOf = async (branch: string): Promise<readonly string[]> =>
    (await repository.runGitAsync(["config", "--local", "--list"])).split("\n").filter(t => t.startsWith(`branch.${branch}.`));

  test("undoes a switch to a branch only on a remote by switching back and deleting the tracking branch it made, its tracking settings and all, keeping the remote's branch", async () => {
    await repository.runGitAsync(["remote", "add", "origin", repository.folder]);
    const tip = await idOf("side");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/colleague", tip]);
    const switched = await writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "colleague"));
    const made = [await branchOf(), (await repository.runGitAsync(["rev-parse", "--abbrev-ref", "colleague@{upstream}"])).trim(), await idOf("colleague"), (await settingsOf("colleague")).length];

    await undoAsync(switched);

    assert.deepEqual(made, ["colleague", "origin/colleague", tip, 2]);
    assert.deepEqual([await branchOf(), (await repository.runGitAsync(["branch", "--list", "colleague"])).trim(), await idOf("refs/remotes/origin/colleague"), await settingsOf("colleague"), await statusOf()],
      ["main", "", tip, [], ""]);
  });

  test("undoes a new branch given an upstream after it by deleting the branch with its settings, and keeps the settings a branch had before the write made it", async () => {
    const created = await writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    await repository.runGitAsync(["config", "branch.feature.merge", "refs/heads/feature"]);
    await undoAsync(created);
    const fresh = [await branchOf(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), await settingsOf("feature")];

    await repository.runGitAsync(["config", "branch.kept.description", "Settings from before"]);
    const again = await writeAsync(new BranchCreateWriter(runner, hooks, "kept", new SessionBranches(), null));
    await undoAsync(again);

    assert.deepEqual(fresh, ["main", "", []]);
    assert.deepEqual([await branchOf(), (await repository.runGitAsync(["branch", "--list", "kept"])).trim(), await settingsOf("kept")], ["main", "", ["branch.kept.description=Settings from before"]]);
  });

  test("keeps a new branch's settings when the list of settings before the write, or the undo's own, was cut short, since it can't tell they are new", async () => {
    runner.truncating = "config --local --name-only";
    const created = await writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    runner.truncating = null;
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    await undoAsync(created);
    const before = [await branchOf(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), await settingsOf("feature")];

    const again = await writeAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.topic.remote", "origin"]);
    runner.truncating = "config --local --name-only";
    await undoAsync(again);

    assert.deepEqual(before, ["main", "", ["branch.feature.remote=origin"]]);
    assert.deepEqual([await branchOf(), (await repository.runGitAsync(["branch", "--list", "topic"])).trim(), await settingsOf("topic")], ["main", "", ["branch.topic.remote=origin"]]);
  });

  test("finishes an undo whose settings git couldn't remove, branch deleted, entry taken out and the undo recorded, and names the branches whose settings it kept", async () => {
    const created = await writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    runner.failing = "--remove-section";
    runner.failingErrors = "error: could not lock config file .git/config";

    await assert.rejects(undoAsync(created), (error: unknown) => error instanceof UndoSettingsKeptException && error.code === FailureCode.Unavailable
      && error.branches.join() === "feature" && error.output?.text === "error: could not lock config file .git/config");

    assert.deepEqual([await branchOf(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), journal.find(folders.commonGitFolder, created.id), await settingsOf("feature")],
      ["main", "", null, ["branch.feature.remote=origin"]]);
    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => [t.method, t.undo]), [[GitNames.undoMethod, UndoMode.None]]);
  });

  const makeTwoAsync = async (): Promise<GitJournalEntry> => {
    const made = await writeAsync(new RefWriter(runner, GitNames.fetchMethod, ["fetch", "--quiet", ".", "main:refs/heads/one", "main:refs/heads/two"], "fetch", null));
    for (const branch of ["one", "two"])
      await repository.runGitAsync(["config", `branch.${branch}.remote`, "origin"]);
    return made;
  };
  const keptAsync = async (made: GitJournalEntry): Promise<readonly unknown[]> => [
    (await repository.runGitAsync(["branch", "--list", "one", "two"])).trim(),
    journal.find(folders.commonGitFolder, made.id),
    journal.read(folders.commonGitFolder).entries.map(t => t.method),
    [...await settingsOf("one"), ...await settingsOf("two")]];

  test("finishes an undo cancelled while it removes a made branch's settings, records it, and names every branch whose settings it kept", async () => {
    const made = await makeTwoAsync();
    const cancel = new AbortController();
    runner.starting = command => {
      if (command.includes("--remove-section"))
        cancel.abort();
    };

    await assert.rejects(writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, made.id), null, cancel.signal),
      (error: unknown) => error instanceof UndoSettingsKeptException && error.branches.join() === "one,two");

    assert.deepEqual(await keptAsync(made), ["", null, [GitNames.undoMethod], ["branch.one.remote=origin", "branch.two.remote=origin"]]);
  });

  test("finishes an undo whose settings removal runs out of time, records it, and names every branch whose settings it kept", async () => {
    const made = await makeTwoAsync();
    runner.throwing = ["--remove-section", new ProgramTimedOutException("git", 1_000)];

    await assert.rejects(undoAsync(made), (error: unknown) => error instanceof UndoSettingsKeptException && error.code === FailureCode.Unavailable && error.branches.join() === "one,two");

    assert.deepEqual(await keptAsync(made), ["", null, [GitNames.undoMethod], ["branch.one.remote=origin", "branch.two.remote=origin"]]);
  });

  test("passes on a failure of the settings removal that is neither a cancel nor a time limit", async () => {
    const made = await makeTwoAsync();
    runner.throwing = ["--remove-section", new Error("broken")];

    await assert.rejects(undoAsync(made), { message: "broken" });
  });

  const cancelAfterRemovalAsync = async (made: GitJournalEntry, reread: "whole" | "cut" | Error, last: number = 1): Promise<unknown> => {
    const cancel = new AbortController();
    let removals = 0;
    let failure: Error | null = null;
    runner.starting = command => {
      if (command.includes("--remove-section"))
        removals += 1;
      const thrown = failure;
      if (!Object.isNull(thrown) && command.includes("--name-only")) {
        failure = null;
        throw thrown;
      }
    };
    runner.finishing = command => {
      if (!command.includes("--remove-section") || removals < last)
        return;
      cancel.abort();
      runner.truncating = reread === "cut" ? "config --local --name-only" : null;
      failure = reread instanceof Error ? reread : null;
      throw cancel.signal.reason;
    };
    const error: unknown = await writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, made.id), null, cancel.signal)
      .then(() => null, (thrown: unknown) => thrown);
    assert.equal(removals, last);
    return error;
  };
  const branchesOf = (error: unknown): readonly string[] => {
    assert.ok(error instanceof UndoSettingsKeptException);
    return error.branches;
  };

  test("names only the branches whose settings stay when a cancel lands after git removed one, and starts no removal after the cancel", async () => {
    const made = await makeTwoAsync();

    const kept = branchesOf(await cancelAfterRemovalAsync(made, "whole"));

    assert.deepEqual([kept, ...await keptAsync(made)], [["two"], "", null, [GitNames.undoMethod], ["branch.two.remote=origin"]]);
  });

  test("names every branch from the cancel on when the settings it reads again are cut short, or that read fails", async () => {
    const cut = branchesOf(await cancelAfterRemovalAsync(await makeTwoAsync(), "cut"));
    const cutSettings = [await settingsOf("one"), await settingsOf("two")];
    runner.truncating = null;
    await repository.runGitAsync(["config", "--remove-section", "branch.two"]);
    const made = await makeTwoAsync();

    const failed = branchesOf(await cancelAfterRemovalAsync(made, new GitFailedException("config", { text: "failed", source: UntrustedSource.Repository })));

    assert.deepEqual([cut, cutSettings, failed, ...await keptAsync(made)],
      [["one", "two"], [[], ["branch.two.remote=origin"]], ["one", "two"], "", null, [GitNames.undoMethod, GitNames.undoMethod], ["branch.two.remote=origin"]]);
  });

  test("passes on a read of the settings again that fails other than git's way", async () => {
    const error = await cancelAfterRemovalAsync(await makeTwoAsync(), new Error("broken"));

    assert.ok(error instanceof WriteOutcomeUnknownException);
  });

  test("records as done an undo whose cancel lands after git removed the last branch's settings, naming no branch", async () => {
    const made = await makeTwoAsync();

    const error = await cancelAfterRemovalAsync(made, "whole", 2);

    assert.deepEqual([error, ...await keptAsync(made)], [null, "", null, [GitNames.undoMethod], []]);
  });

  test("undoes a cherry-pick by resetting back keeping local changes, and a mixed reset by resetting forward with its index", async () => {
    const first = await idOf("HEAD");
    const pick = await writeAsync(new PickWriter(runner, hooks, GitNames.cherryPickMethod, await idOf("side~1")));
    await repository.writeAsync("a.txt", "local\n");

    await undoAsync(pick);
    assert.deepEqual([await idOf("HEAD"), await statusOf()], [first, " M a.txt\n"]);

    await repository.runGitAsync(["checkout", "--", "a.txt"]);
    const second = await commitAsync("c.txt");
    const reset = await writeAsync(new ResetWriter(runner, ResetMode.Mixed, first));
    assert.equal(await statusOf(), "?? c.txt\n");
    await undoAsync(reset);
    assert.deepEqual([await idOf("HEAD"), await statusOf()], [second.moves[0]?.after, ""]);
  });

  test("undoes a finished interactive rebase by putting the branch and the stacked branch it moved back at their old tips", async () => {
    await repository.runGitAsync(["switch", "--quiet", "side"]);
    await repository.runGitAsync(["branch", "stacked", "side~1"]);
    const tip = await idOf("side");
    const stacked = await idOf("stacked");
    const steps = [new RebaseStep(stacked, RebaseAction.Reword, "Add b, reworded"), new RebaseStep(tip, RebaseAction.Pick, null)];
    const rebase = await writeAsync(new RebaseWriter(runner, hooks, await idOf("main"), steps, true));
    assert.deepEqual([rebase.undo, await idOf("side") === tip, await idOf("stacked") === stacked], [UndoMode.Keep, false, false]);

    await undoAsync(rebase);

    assert.deepEqual([await branchOf(), await idOf("side"), await idOf("stacked"), await statusOf()], ["side", tip, stacked, ""]);
  });

  test("undoes a commit on a detached HEAD by moving HEAD itself back, and a switch from a detached HEAD by detaching it again", async () => {
    const first = await idOf("HEAD");
    await repository.runGitAsync(["switch", "--quiet", "--detach", "side"]);
    const side = await idOf("HEAD");
    const commit = await commitAsync("c.txt");
    assert.deepEqual(commit.moves.map(t => t.name), ["HEAD"]);

    await undoAsync(commit);
    assert.deepEqual([await idOf("HEAD"), await branchOf()], [side, ""]);

    await repository.runGitAsync(["reset", "--quiet", "--hard"]);
    const away = await writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "main"));
    await undoAsync(away);
    assert.deepEqual([await idOf("HEAD"), await branchOf()], [side, ""]);

    await repository.runGitAsync(["switch", "--quiet", "--detach", "main"]);
    const same = await writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "main"));
    assert.deepEqual(same.moves, []);
    await undoAsync(same);
    assert.deepEqual([await idOf("HEAD"), await branchOf()], [first, ""]);

    const pick = await writeAsync(new PickWriter(runner, hooks, GitNames.cherryPickMethod, await idOf("side~1")));
    assert.deepEqual([pick.undo, pick.moves.map(t => t.name)], [UndoMode.Keep, ["HEAD"]]);
    await undoAsync(pick);
    assert.deepEqual([await idOf("HEAD"), await branchOf()], [first, ""]);
  });

  test("refuses a write that can't be undone, an entry whose branch is checked out no more, and any undo while a cherry-pick stops on a conflict", async () => {
    const now = await snapshots.readAsync(folders, false);
    const none = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pushMethod, UndoMode.None, now, now);
    await refusedAsync(undoAsync(none), UndoNotPossibleException, FailureCode.Refused);

    const commit = await commitAsync("c.txt");
    await repository.runGitAsync(["switch", "--quiet", "side"]);
    await assert.rejects(undoAsync(commit), (error: unknown) => error instanceof UndoMovedException && error.code === FailureCode.Stale && error.message === "Something the write changed has moved since, so undoing it would lose that change. Nothing was undone: look at what changed in History, and change it back yourself if you still want to.");

    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.writeAsync("a.txt", "main a\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Change a on main"]);
    await repository.runGitAsync(["cherry-pick", "side"]).catch(() => undefined);
    await refusedAsync(undoAsync(commit), UndoDuringOperationException, FailureCode.Refused);
  });

  test("refuses to reset back to a branch that had no commit, or to switch back to a HEAD that had none", async () => {
    const head = await idOf("HEAD");
    const now = await snapshots.readAsync(folders, false);
    const unborn = new RefSnapshot("main", null, new Map([...now.refs].filter(([name]) => name !== "refs/heads/main")), null);
    const kept = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pullMethod, UndoMode.Keep, unborn, now);
    assert.deepEqual(kept.moves.map(t => [t.name, t.before, t.after]), [["refs/heads/main", null, head]]);
    await refusedAsync(undoAsync(kept), UndoNotPossibleException, FailureCode.Refused);
    const unmoved = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pullMethod, UndoMode.Mixed, now, now);
    await refusedAsync(undoAsync(unmoved), UndoNotPossibleException, FailureCode.Refused);

    await repository.runGitAsync(["switch", "--quiet", "--orphan", "fresh"]);
    const orphan = await snapshots.readAsync(folders, false);
    const detached = new RefSnapshot(null, null, orphan.refs, null);
    const switched = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.switchBranchMethod, UndoMode.Switch, detached, orphan);
    await refusedAsync(undoAsync(switched), UndoNotPossibleException, FailureCode.Refused);
  });

  test("undoes a write that deleted a ref by making it again, and passes on git's failure to put the index back", async () => {
    await repository.runGitAsync(["tag", "gone"]);
    const tagged = await snapshots.readAsync(folders, true);
    await repository.runGitAsync(["tag", "--delete", "gone"]);
    const deleted = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.resetMethod, UndoMode.Refs, tagged, await snapshots.readAsync(folders, true));

    await undoAsync(deleted);

    assert.equal(await idOf("refs/tags/gone"), await idOf("HEAD"));
    const now = await snapshots.readAsync(folders, true);
    const missing = new RefSnapshot(now.branch, now.head, now.refs, "0".repeat(40));
    const staged = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.stageMethod, UndoMode.Index, missing, now);
    await refusedAsync(undoAsync(staged), GitFailedException, FailureCode.Unavailable);
  });

  test("undoes a rename of the checked-out branch by renaming it back, so HEAD and its upstream follow it", async () => {
    await repository.runGitAsync(["config", "branch.main.remote", "origin"]);
    const renamed = await writeAsync(new RefWriter(runner, GitNames.renameBranchMethod, ["branch", "--move", "main", "trunk"], "branch", null));
    assert.equal(await branchOf(), "trunk");

    await undoAsync(renamed);

    assert.equal(await branchOf(), "main");
    assert.equal((await repository.runGitAsync(["config", "branch.main.remote"])).trim(), "origin");
    assert.equal((await repository.runGitAsync(["branch", "--list", "trunk"])).trim(), "");
    assert.equal(await statusOf(), "");
  });

  test("puts the refs back when a rename's entry moved no branch to rename back", async () => {
    const before = await snapshots.readAsync(folders, true);
    await repository.runGitAsync(["tag", "made"]);
    const entry = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.renameBranchMethod, UndoMode.Refs, before, await snapshots.readAsync(folders, true));

    await undoAsync(entry);

    assert.equal((await repository.runGitAsync(["tag", "--list", "made"])).trim(), "");
  });

  test("tells an agent's undo of a deleted branch that its settings don't come back", async () => {
    await repository.runGitAsync(["branch", "spare"]);
    const deleted = await writeAsync(new RefWriter(runner, GitNames.deleteBranchMethod, ["branch", "-d", "spare"], "branch", null));
    const request = await new UndoWriter(runner, snapshots, journal, store, deleted.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual(request?.details.at(-1), { label: "Note", kind: PermissionDetailKind.Text,
      value: "The branch comes back at its commit, but its upstream and other settings were removed with it and don't come back." });
  });

  test("asks an agent's undo as High risk, once, naming the method and each ref it puts back", async () => {
    const first = await idOf("HEAD");
    const commit = await commitAsync("c.txt");
    const request = await new UndoWriter(runner, snapshots, journal, store, commit.id).requestAsync(folders, await statuses.readAsync(folders), null);
    const after = await idOf("HEAD");

    assert.deepEqual(request, {
      action: GitNames.undoMethod,
      subject: folders.top,
      title: "Undo git.commit",
      details: [{ label: "Refs", kind: PermissionDetailKind.Code, value: `refs/heads/main ${after.slice(0, 7)} to ${first.slice(0, 7)}` }],
      risk: ToolRisk.High,
      options: [PermissionOption.AllowOnce, PermissionOption.Deny]
    });
  });

  test("undoes a discard by putting only its paths back from the checkpoint taken before it, leaving later changes elsewhere", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    await repository.writeAsync("new.txt", "new\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt", "new.txt"], store, unlogged));
    const discarded = await statusOf();
    await repository.writeAsync("b.txt", "later\n");
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
      await repository.writeAsync("new.txt", "new\n");
    };

    await undoAsync(discard);

    assert.deepEqual([discard.undo, discard.checkpoint, discard.paths, discarded], [UndoMode.Checkpoint, FakeCheckpoints.id, ["a.txt", "new.txt"], ""]);
    assert.deepEqual(fake.previews.map(t => [t.checkpoint, t.paths, t.folder.path]), [[FakeCheckpoints.id, ["a.txt", "new.txt"], folders.top]]);
    assert.deepEqual([await statusOf(), journal.find(folders.commonGitFolder, discard.id)], [" M a.txt\n?? b.txt\n?? new.txt\n", null]);
  });

  test("undoes a discard though another branch moved during it and again since, putting back only its paths and leaving that branch where it is now", async () => {
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    const main = await idOf("main");
    const side = await idOf("side");
    await repository.writeAsync("a.txt", "edited\n");
    fake.onCapture = async () => {
      await repository.runGitAsync(["update-ref", "refs/heads/side", main]);
    };
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    await repository.runGitAsync(["update-ref", "refs/heads/side", side]);
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
    };

    await undoAsync(discard);

    assert.deepEqual(discard.moves.map(t => t.name), ["refs/heads/side"]);
    assert.deepEqual([fake.restores.length, await statusOf(), await idOf("side"), journal.find(folders.commonGitFolder, discard.id)], [1, " M a.txt\n", side, null]);
  });

  test("undoes a discard of a file with staged changes, which the discard leaves staged, though another file changed after the status the undo was based on", async () => {
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const basedOn = (await statuses.readAsync(folders)).fingerprint;
    await repository.writeAsync("b.txt", "later\n");
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
    };

    await writes.runAsync(folders, basedOn, new UndoWriter(runner, snapshots, journal, store, discard.id), null);

    assert.deepEqual([fake.restores.length, await statusOf(), journal.find(folders.commonGitFolder, discard.id)], [1, "MM a.txt\n?? b.txt\n", null]);
  });

  test("refuses to undo a discard once a path it put back changed since, saying why, restoring nothing and keeping its entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    await repository.writeAsync("a.txt", "edited again\n");
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));

    await assert.rejects(undoAsync(discard), (error: unknown) => error instanceof UndoPathsChangedException && error.code === FailureCode.Stale
      && error.message === "A file the discard put back has changed since, so undoing the discard would lose that change. Nothing was undone.");

    assert.deepEqual([fake.previews.length, fake.restores.length, await statusOf(), journal.find(folders.commonGitFolder, discard.id)?.id], [0, 0, " M a.txt\n", discard.id]);
  });

  test("refuses to undo a discard when a path it put back changes while the checkpoint's preview runs, restoring nothing and keeping the change and the entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.onPreview = () => repository.writeAsync("a.txt", "edited during the preview\n");

    await assert.rejects(undoAsync(discard), (error: unknown) => error instanceof UndoPathsChangedException && error.code === FailureCode.Stale);

    assert.deepEqual([fake.previews.length, fake.restores.length, await readFile(path.join(repository.folder, "a.txt"), "utf8"), journal.find(folders.commonGitFolder, discard.id)?.id],
      [1, 0, "edited during the preview\n", discard.id]);
  });

  test("refuses a discard's undo once its checkpoint is gone, restoring nothing, and drops its entry so Undo no longer offers it", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.preview = new PreviewResult(PreviewOutcome.CheckpointMissing, null);

    await refusedAsync(undoAsync(discard), CheckpointGoneException, FailureCode.Refused);

    assert.deepEqual([fake.restores.length, await statusOf(), journal.find(folders.commonGitFolder, discard.id)], [0, "", null]);
  });

  test("keeps a discard's entry when its restore fails for any other reason, so its undo can be tried again", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.restore = new RestoreResult(RestoreOutcome.LowDiskSpace, null, null);

    await refusedAsync(undoAsync(discard), CheckpointFailedException, FailureCode.Unavailable);

    assert.equal(journal.find(folders.commonGitFolder, discard.id)?.id, discard.id);
  });

  test("can't undo a discard once the checkpoints module is off, and keeps its entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    checkpoints = null;

    await assert.rejects(undoAsync(discard), (error: unknown) => error instanceof UndoNotPossibleException && error.code === FailureCode.Refused
      && error.message === "The checkpoints module is off, so this write can't be undone now. Nothing was undone: turn checkpoints on, then undo again.");

    assert.equal(journal.find(folders.commonGitFolder, discard.id)?.id, discard.id);
  });

  test("asks an agent's undo of a discard naming the paths it puts back", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));

    const request = await new UndoWriter(runner, snapshots, journal, store, discard.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual(request?.details, [{ label: "Paths", kind: PermissionDetailKind.Code, value: "a.txt" }]);
  });

  test("undoes a write that moved HEAD only in its own worktree, though another worktree of the repository is detached at the same commit, and a branch made at a commit from either", async () => {
    await repository.runGitAsync(["switch", "--quiet", "--detach"]);
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "--detach", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    const commit = await commitAsync("c.txt");
    const made = await idOf("HEAD");
    await repository.runGitAsync(["-C", other, "switch", "--quiet", "--detach", made]);
    const at = await writeAsync(new BranchAtWriter(runner, "at-side", await idOf("side")));
    const undoInAsync = async (where: RepositoryFolders, entry: GitJournalEntry): Promise<void> => {
      await writes.runAsync(where, (await statuses.readAsync(where)).fingerprint, new UndoWriter(runner, snapshots, journal, store, entry.id), null);
    };

    await refusedAsync(undoInAsync(otherFolders, commit), UndoOtherWorktreeException, FailureCode.Refused);
    const heads = [(await repository.runGitAsync(["-C", other, "rev-parse", "HEAD"])).trim(), await idOf("HEAD")];
    await undoInAsync(otherFolders, at);
    await undoAsync(commit);

    assert.deepEqual([heads, await repository.runGitAsync(["branch", "--list", "at-side"]), (await repository.runGitAsync(["-C", other, "rev-parse", "HEAD"])).trim(), await statusOf()],
      [[made, made], "", made, "A  c.txt\n"]);
  });

  test("undoes a branch made at a commit from a worktree on another branch, since the write moved no HEAD", async () => {
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "-b", "elsewhere", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    const at = await writeAsync(new BranchAtWriter(runner, "at-side", await idOf("side")));

    await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, at.id), null);

    assert.equal(await repository.runGitAsync(["branch", "--list", "at-side"]), "");
  });

  test("refuses to undo a branch made at a commit once the worktree the undo runs in has switched to it, from that worktree or another on that branch", async () => {
    const at = await writeAsync(new BranchAtWriter(runner, "at-side", await idOf("side")));
    await repository.runGitAsync(["switch", "--quiet", "at-side"]);
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "-b", "elsewhere", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);

    await assert.rejects(undoAsync(at), (error: unknown) => error instanceof UndoBranchCheckedOutException);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.runGitAsync(["-C", other, "switch", "--quiet", "at-side"]);
    await assert.rejects(writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, at.id), null),
      (error: unknown) => error instanceof UndoBranchCheckedOutException);

    assert.equal((await repository.runGitAsync(["rev-parse", "at-side"])).trim(), await idOf("side"));
  });

  test("refuses to undo a branch one worktree made at a commit while another has it checked out, naming that worktree, and undoes it once that worktree has left it", async () => {
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "--detach", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new BranchAtWriter(runner, "side-copy", await idOf("HEAD")), null);
    const made = journal.read(otherFolders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(made));
    await repository.runGitAsync(["switch", "--quiet", "side-copy"]);
    const undoInOtherAsync = async (): Promise<void> => {
      await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, snapshots, journal, store, made.id), null);
    };

    const refusal: unknown = await undoInOtherAsync().then(() => null, (error: unknown) => error);
    const kept = await repository.runGitAsync(["branch", "--list", "side-copy"]);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await undoInOtherAsync();

    assert.ok(refusal instanceof UndoBranchCheckedOutException);
    assert.deepEqual([refusal.branch, await realpath(refusal.worktree), refusal.code, kept, await repository.runGitAsync(["branch", "--list", "side-copy"])],
      ["side-copy", await realpath(repository.folder), FailureCode.Refused, "* side-copy\n", ""]);
  });
});
