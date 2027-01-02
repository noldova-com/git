/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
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
import { AppDatabases } from "../../src/services/app-databases.ts";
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
import { GitRefusals } from "../fixtures/git-refusals.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

class KeptAfterUndo {
  public readonly branches: string;
  public readonly entry: GitJournalEntry | null;
  public readonly methods: readonly string[];
  public readonly settings: readonly string[];

  public constructor(branches: string, entry: GitJournalEntry | null, methods: readonly string[], settings: readonly string[]) {
    this.branches = branches;
    this.entry = entry;
    this.methods = methods;
    this.settings = settings;
  }
}

class UndoRepository {
  private readonly repository: RepositoryFixture;
  private readonly runner: ScriptedRunnerFixture;
  private readonly statuses: StatusReader;
  private readonly snapshots: RefSnapshotReader;
  private readonly hooks: HooksReader;
  private readonly journal: Journal;
  private readonly writes: WriteRunner;
  private readonly folders: RepositoryFolders;
  private readonly store: CheckpointStore;

  public constructor(repository: RepositoryFixture, runner: ScriptedRunnerFixture, statuses: StatusReader, snapshots: RefSnapshotReader, hooks: HooksReader,
    journal: Journal, writes: WriteRunner, folders: RepositoryFolders, store: CheckpointStore) {
    this.repository = repository;
    this.runner = runner;
    this.statuses = statuses;
    this.snapshots = snapshots;
    this.hooks = hooks;
    this.journal = journal;
    this.writes = writes;
    this.folders = folders;
    this.store = store;
  }

  public static branchesOf(error: unknown): readonly string[] {
    assert.ok(error instanceof UndoSettingsKeptException);

    return error.branches;
  }

  public async idAsync(revision: string): Promise<string> {
    return (await this.repository.runGitAsync(["rev-parse", revision])).trim();
  }

  public async statusAsync(): Promise<string> {
    return await this.repository.runGitAsync(["status", "--porcelain=v1"]);
  }

  public async branchAsync(): Promise<string> {
    return (await this.repository.runGitAsync(["branch", "--show-current"])).trim();
  }

  public async writeAsync(write: IGitWrite): Promise<GitJournalEntry> {
    await this.writes.runAsync(this.folders, (await this.statuses.readAsync(this.folders)).fingerprint, write, null);
    const entry: GitJournalEntry | undefined = this.journal.read(this.folders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(entry));

    return entry;
  }

  public async undoAsync(entry: GitJournalEntry): Promise<void> {
    await this.undoInAsync(this.folders, entry);
  }

  public async undoInAsync(where: RepositoryFolders, entry: GitJournalEntry): Promise<void> {
    await this.writes.runAsync(where, (await this.statuses.readAsync(where)).fingerprint, new UndoWriter(this.runner, AppDatabases.none, this.snapshots, this.journal, this.store, entry.id), null);
  }

  public async commitAsync(file: string): Promise<GitJournalEntry> {
    await this.repository.writeAsync(file, `${file}\n`);
    await this.repository.runGitAsync(["add", file]);

    return await this.writeAsync(new CommitWriter(this.runner, this.hooks, `Add ${file}`));
  }

  public async settingsAsync(branch: string): Promise<readonly string[]> {
    return (await this.repository.runGitAsync(["config", "--local", "--list"])).split("\n").filter(t => t.startsWith(`branch.${branch}.`));
  }

  public async makeTwoAsync(): Promise<GitJournalEntry> {
    const made: GitJournalEntry = await this.writeAsync(new RefWriter(this.runner, GitNames.fetchMethod, ["fetch", "--quiet", ".", "main:refs/heads/one", "main:refs/heads/two"], "fetch", null, null, ["one", "two"]));
    for (const branch of ["one", "two"])
      await this.repository.runGitAsync(["config", `branch.${branch}.remote`, "origin"]);

    return made;
  }

  public async keptAsync(made: GitJournalEntry): Promise<KeptAfterUndo> {
    return new KeptAfterUndo(
      (await this.repository.runGitAsync(["branch", "--list", "one", "two"])).trim(),
      this.journal.find(this.folders.commonGitFolder, made.id),
      this.journal.read(this.folders.commonGitFolder).entries.map(t => t.method),
      [...await this.settingsAsync("one"), ...await this.settingsAsync("two")]);
  }

  public async cancelAfterRemovalAsync(made: GitJournalEntry, reread: "whole" | "cut" | Error, last: number = 1): Promise<unknown> {
    const cancel: AbortController = new AbortController();
    let removals = 0;
    let failure: Error | null = null;
    this.runner.starting = command => {
      if (command.includes("--remove-section"))
        removals += 1;
      const thrown = failure;
      if (!Object.isNull(thrown) && command.includes("--name-only")) {
        failure = null;
        throw thrown;
      }
    };
    this.runner.finishing = command => {
      if (!command.includes("--remove-section") || removals < last)
        return;
      cancel.abort();
      this.runner.truncating = reread === "cut" ? "config --local --name-only" : null;
      failure = reread instanceof Error ? reread : null;
      throw cancel.signal.reason;
    };
    const error: unknown = await this.writes.runAsync(this.folders, (await this.statuses.readAsync(this.folders)).fingerprint,
      new UndoWriter(this.runner, AppDatabases.none, this.snapshots, this.journal, this.store, made.id), null, cancel.signal).then(() => null, (thrown: unknown) => thrown);
    assert.equal(removals, last);

    return error;
  }
}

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
  let git: UndoRepository;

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
    statuses = new StatusReader(runner, AppDatabases.none);
    snapshots = new RefSnapshotReader(runner, supervisor.context);
    hooks = new HooksReader(runner, AppDatabases.none);
    filters = new FilterOptionsReader(runner);
    journal = new Journal();
    checkpoints = new FakeCheckpoints();
    writes = new WriteRunner(statuses, snapshots, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    git = new UndoRepository(repository, runner, statuses, snapshots, hooks, journal, writes, folders, store);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("undoes a commit by moving the branch back with its changes still staged, and calls a second undo of the same entry unknown", async () => {
    const first = await git.idAsync("HEAD");
    const commit = await git.commitAsync("c.txt");

    await git.undoAsync(commit);

    assert.deepEqual([await git.idAsync("HEAD"), await git.statusAsync()], [first, "A  c.txt\n"]);
    await assert.rejects(git.undoAsync(commit), GitRefusals.coded(UndoUnknownException, FailureCode.Stale));
  });

  test("undoes staging by putting the index's tree back, and refuses once the index has changed since", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    const stage = await git.writeAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
    assert.equal(stage.undo, UndoMode.Index);

    await git.undoAsync(stage);
    assert.equal(await git.statusAsync(), " M a.txt\n");

    const again = await git.writeAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
    await repository.writeAsync("c.txt", "c\n");
    await repository.runGitAsync(["add", "c.txt"]);
    await assert.rejects(git.undoAsync(again), (error: unknown) => error instanceof UndoMovedException && error.code === FailureCode.Stale
      && error.message === "What is staged has changed since the write, so undoing it would lose that change. Nothing was undone: look at Staged in the Git view, and stage or unstage it back yourself if you still want to.");
  });

  test("refuses to undo staging when the index changes right before git puts its tree back, and leaves the index as it is then", async () => {
    const index = path.join(repository.gitFolder, "index");
    await repository.writeAsync("c.txt", "c\n");
    await repository.runGitAsync(["add", "c.txt"]);
    const changed = await readFile(index);
    await repository.runGitAsync(["rm", "--quiet", "--cached", "c.txt"]);
    await repository.writeAsync("a.txt", "changed\n");
    const stage = await git.writeAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
    runner.starting = command => {
      if (command.includes("read-tree"))
        writeFileSync(index, changed);
    };

    await assert.rejects(git.undoAsync(stage), (error: unknown) => error instanceof UndoMovedException && error.message.startsWith("What is staged has changed since the write"));

    assert.equal(await git.statusAsync(), " M a.txt\nA  c.txt\n");
  });

  test("undoes a branch made and switched to by switching back and deleting it, and a branch made at a commit by deleting it", async () => {
    const created = await git.writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    assert.equal(await git.branchAsync(), "feature");

    await git.undoAsync(created);
    assert.equal(await git.branchAsync(), "main");
    assert.equal(await repository.runGitAsync(["branch", "--list", "feature"]), "");

    const at = await git.writeAsync(new BranchAtWriter(runner, "at-side", await git.idAsync("side")));
    await git.undoAsync(at);
    assert.equal(await repository.runGitAsync(["branch", "--list", "at-side"]), "");
  });

  test("undoes a switch to a branch only on a remote by switching back and deleting the tracking branch it made, its tracking settings and all, keeping the remote's branch", async () => {
    await repository.runGitAsync(["remote", "add", "origin", repository.folder]);
    const tip = await git.idAsync("side");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/colleague", tip]);
    const switched = await git.writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "colleague"));
    const made = [await git.branchAsync(), (await repository.runGitAsync(["rev-parse", "--abbrev-ref", "colleague@{upstream}"])).trim(), await git.idAsync("colleague"), (await git.settingsAsync("colleague")).length];

    await git.undoAsync(switched);

    assert.deepEqual(made, ["colleague", "origin/colleague", tip, 2]);
    assert.deepEqual([await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "colleague"])).trim(), await git.idAsync("refs/remotes/origin/colleague"), await git.settingsAsync("colleague"), await git.statusAsync()],
      ["main", "", tip, [], ""]);
  });

  test("undoes a new branch given an upstream after it by deleting the branch with its settings, and keeps the settings a branch had before the write made it", async () => {
    const created = await git.writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    await repository.runGitAsync(["config", "branch.feature.merge", "refs/heads/feature"]);
    await git.undoAsync(created);
    const fresh = [await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), await git.settingsAsync("feature")];

    await repository.runGitAsync(["config", "branch.kept.description", "Settings from before"]);
    const again = await git.writeAsync(new BranchCreateWriter(runner, hooks, "kept", new SessionBranches(), null));
    await git.undoAsync(again);

    assert.deepEqual(fresh, ["main", "", []]);
    assert.deepEqual([await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "kept"])).trim(), await git.settingsAsync("kept")], ["main", "", ["branch.kept.description=Settings from before"]]);
  });

  test("keeps a new branch's settings when the list of settings before the write, or the undo's own, was cut short, since it can't tell they are new", async () => {
    runner.truncating = "config --local --name-only";
    const created = await git.writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    runner.truncating = null;
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    await git.undoAsync(created);
    const before = [await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), await git.settingsAsync("feature")];

    const again = await git.writeAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.topic.remote", "origin"]);
    runner.truncating = "config --local --name-only";
    await git.undoAsync(again);

    assert.deepEqual(before, ["main", "", ["branch.feature.remote=origin"]]);
    assert.deepEqual([await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "topic"])).trim(), await git.settingsAsync("topic")], ["main", "", ["branch.topic.remote=origin"]]);
  });

  test("finishes an undo whose settings git couldn't remove, branch deleted, entry taken out and the undo recorded, and names the branches whose settings it kept", async () => {
    const created = await git.writeAsync(new BranchCreateWriter(runner, hooks, "feature", new SessionBranches(), null));
    await repository.runGitAsync(["config", "branch.feature.remote", "origin"]);
    runner.failing = "--remove-section";
    runner.failingErrors = "error: could not lock config file .git/config";

    await assert.rejects(git.undoAsync(created), (error: unknown) => error instanceof UndoSettingsKeptException && error.code === FailureCode.Unavailable
      && error.branches.join() === "feature" && error.output?.text === "error: could not lock config file .git/config");

    assert.deepEqual([await git.branchAsync(), (await repository.runGitAsync(["branch", "--list", "feature"])).trim(), journal.find(folders.commonGitFolder, created.id), await git.settingsAsync("feature")],
      ["main", "", null, ["branch.feature.remote=origin"]]);
    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => [t.method, t.undo]), [[GitNames.undoMethod, UndoMode.None]]);
  });

  test("keeps what git printed for each branch whose settings it couldn't remove with the command that printed it", async () => {
    const made = await git.makeTwoAsync();
    runner.failing = "--remove-section";
    runner.starting = command => {
      runner.failingErrors = `error: ${command.split(" ").at(-1) ?? ""}\n`;
    };

    await assert.rejects(git.undoAsync(made), (error: unknown) => {
      assert.ok(error instanceof UndoSettingsKeptException);
      assert.equal(error.output?.text, "error: branch.one\nerror: branch.two\n");
      assert.deepEqual(error.output.runs?.map(t => [t.run.run.arguments.at(-1), t.text]), [["branch.one", "error: branch.one\n"], ["branch.two", "error: branch.two\n"]]);
      return true;
    });
  });

  test("finishes an undo cancelled while it removes a made branch's settings, records it, and names every branch whose settings it kept", async () => {
    const made = await git.makeTwoAsync();
    const cancel = new AbortController();
    runner.starting = command => {
      if (command.includes("--remove-section"))
        cancel.abort();
    };

    await assert.rejects(writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, made.id), null, cancel.signal),
      (error: unknown) => error instanceof UndoSettingsKeptException && error.branches.join() === "one,two");

    assert.deepEqual(await git.keptAsync(made), new KeptAfterUndo("", null, [GitNames.undoMethod], ["branch.one.remote=origin", "branch.two.remote=origin"]));
  });

  test("finishes an undo whose settings removal runs out of time, records it, and names every branch whose settings it kept", async () => {
    const made = await git.makeTwoAsync();
    runner.throwing = ["--remove-section", new ProgramTimedOutException("git", 1_000)];

    await assert.rejects(git.undoAsync(made), (error: unknown) => error instanceof UndoSettingsKeptException && error.code === FailureCode.Unavailable && error.branches.join() === "one,two");

    assert.deepEqual(await git.keptAsync(made), new KeptAfterUndo("", null, [GitNames.undoMethod], ["branch.one.remote=origin", "branch.two.remote=origin"]));
  });

  test("passes on a failure of the settings removal that is neither a cancel nor a time limit", async () => {
    const made = await git.makeTwoAsync();
    runner.throwing = ["--remove-section", new Error("broken")];

    await assert.rejects(git.undoAsync(made), { message: "broken" });
  });

  test("names only the branches whose settings stay when a cancel lands after git removed one, and starts no removal after the cancel", async () => {
    const made = await git.makeTwoAsync();

    const kept = UndoRepository.branchesOf(await git.cancelAfterRemovalAsync(made, "whole"));

    assert.deepEqual([kept, await git.keptAsync(made)], [["two"], new KeptAfterUndo("", null, [GitNames.undoMethod], ["branch.two.remote=origin"])]);
  });

  test("names every branch from the cancel on when the settings it reads again are cut short, or that read fails", async () => {
    const cut = UndoRepository.branchesOf(await git.cancelAfterRemovalAsync(await git.makeTwoAsync(), "cut"));
    const cutSettings = [await git.settingsAsync("one"), await git.settingsAsync("two")];
    runner.truncating = null;
    await repository.runGitAsync(["config", "--remove-section", "branch.two"]);
    const made = await git.makeTwoAsync();

    const failed = UndoRepository.branchesOf(await git.cancelAfterRemovalAsync(made, new GitFailedException("config", { text: "failed", source: UntrustedSource.Repository })));

    assert.deepEqual([cut, cutSettings, failed, await git.keptAsync(made)],
      [["one", "two"], [[], ["branch.two.remote=origin"]], ["one", "two"], new KeptAfterUndo("", null, [GitNames.undoMethod, GitNames.undoMethod], ["branch.two.remote=origin"])]);
  });

  test("passes on a read of the settings again that fails other than git's way", async () => {
    const error = await git.cancelAfterRemovalAsync(await git.makeTwoAsync(), new Error("broken"));

    assert.ok(error instanceof WriteOutcomeUnknownException);
  });

  test("records as done an undo whose cancel lands after git removed the last branch's settings, naming no branch", async () => {
    const made = await git.makeTwoAsync();

    const error = await git.cancelAfterRemovalAsync(made, "whole", 2);

    assert.deepEqual([error, await git.keptAsync(made)], [null, new KeptAfterUndo("", null, [GitNames.undoMethod], [])]);
  });

  test("undoes a cherry-pick by resetting back keeping local changes, and a mixed reset by resetting forward with its index", async () => {
    const first = await git.idAsync("HEAD");
    const pick = await git.writeAsync(new PickWriter(runner, hooks, GitNames.cherryPickMethod, await git.idAsync("side~1")));
    await repository.writeAsync("a.txt", "local\n");

    await git.undoAsync(pick);
    assert.deepEqual([await git.idAsync("HEAD"), await git.statusAsync()], [first, " M a.txt\n"]);

    await repository.runGitAsync(["checkout", "--", "a.txt"]);
    const second = await git.commitAsync("c.txt");
    const reset = await git.writeAsync(new ResetWriter(runner, ResetMode.Mixed, first));
    assert.equal(await git.statusAsync(), "?? c.txt\n");
    await git.undoAsync(reset);
    assert.deepEqual([await git.idAsync("HEAD"), await git.statusAsync()], [second.moves[0]?.after, ""]);
  });

  test("undoes a finished interactive rebase by putting the branch and the stacked branch it moved back at their old tips", async () => {
    await repository.runGitAsync(["switch", "--quiet", "side"]);
    await repository.runGitAsync(["branch", "stacked", "side~1"]);
    const tip = await git.idAsync("side");
    const stacked = await git.idAsync("stacked");
    const steps = [new RebaseStep(stacked, RebaseAction.Reword, "Add b, reworded"), new RebaseStep(tip, RebaseAction.Pick, null)];
    const rebase = await git.writeAsync(new RebaseWriter(runner, hooks, await git.idAsync("main"), steps, true));
    assert.deepEqual([rebase.undo, await git.idAsync("side") === tip, await git.idAsync("stacked") === stacked], [UndoMode.Keep, false, false]);

    await git.undoAsync(rebase);

    assert.deepEqual([await git.branchAsync(), await git.idAsync("side"), await git.idAsync("stacked"), await git.statusAsync()], ["side", tip, stacked, ""]);
  });

  test("undoes a commit on a detached HEAD by moving HEAD itself back, and a switch from a detached HEAD by detaching it again", async () => {
    const first = await git.idAsync("HEAD");
    await repository.runGitAsync(["switch", "--quiet", "--detach", "side"]);
    const side = await git.idAsync("HEAD");
    const commit = await git.commitAsync("c.txt");
    assert.deepEqual(commit.moves.map(t => t.name), ["HEAD"]);

    await git.undoAsync(commit);
    assert.deepEqual([await git.idAsync("HEAD"), await git.branchAsync()], [side, ""]);

    await repository.runGitAsync(["reset", "--quiet", "--hard"]);
    const away = await git.writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "main"));
    await git.undoAsync(away);
    assert.deepEqual([await git.idAsync("HEAD"), await git.branchAsync()], [side, ""]);

    await repository.runGitAsync(["switch", "--quiet", "--detach", "main"]);
    const same = await git.writeAsync(new BranchSwitchWriter(runner, new CheckoutRisksReader(hooks, filters), "main"));
    assert.deepEqual(same.moves, []);
    await git.undoAsync(same);
    assert.deepEqual([await git.idAsync("HEAD"), await git.branchAsync()], [first, ""]);

    const pick = await git.writeAsync(new PickWriter(runner, hooks, GitNames.cherryPickMethod, await git.idAsync("side~1")));
    assert.deepEqual([pick.undo, pick.moves.map(t => t.name)], [UndoMode.Keep, ["HEAD"]]);
    await git.undoAsync(pick);
    assert.deepEqual([await git.idAsync("HEAD"), await git.branchAsync()], [first, ""]);
  });

  test("refuses a write that can't be undone, an entry whose branch is checked out no more, and any undo while a cherry-pick stops on a conflict", async () => {
    const now = await snapshots.readAsync(folders, false);
    const none = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pushMethod, UndoMode.None, now, now);
    await assert.rejects(git.undoAsync(none), GitRefusals.coded(UndoNotPossibleException, FailureCode.Refused));

    const commit = await git.commitAsync("c.txt");
    await repository.runGitAsync(["switch", "--quiet", "side"]);
    await assert.rejects(git.undoAsync(commit), (error: unknown) => error instanceof UndoMovedException && error.code === FailureCode.Stale && error.message === "Something the write changed has moved since, so undoing it would lose that change. Nothing was undone: look at what changed in History, and change it back yourself if you still want to.");

    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.writeAsync("a.txt", "main a\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Change a on main"]);
    await repository.runGitAsync(["cherry-pick", "side"]).catch(() => undefined);
    await assert.rejects(git.undoAsync(commit), GitRefusals.coded(UndoDuringOperationException, FailureCode.Refused));
  });

  test("refuses to reset back to a branch that had no commit, or to switch back to a HEAD that had none", async () => {
    const head = await git.idAsync("HEAD");
    const now = await snapshots.readAsync(folders, false);
    const unborn = new RefSnapshot("main", null, new Map([...now.refs].filter(([name]) => name !== "refs/heads/main")), null);
    const kept = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pullMethod, UndoMode.Keep, unborn, now);
    assert.deepEqual(kept.moves.map(t => [t.name, t.before, t.after]), [["refs/heads/main", null, head]]);
    await assert.rejects(git.undoAsync(kept), GitRefusals.coded(UndoNotPossibleException, FailureCode.Refused));
    const unmoved = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.pullMethod, UndoMode.Mixed, now, now);
    await assert.rejects(git.undoAsync(unmoved), GitRefusals.coded(UndoNotPossibleException, FailureCode.Refused));

    await repository.runGitAsync(["switch", "--quiet", "--orphan", "fresh"]);
    const orphan = await snapshots.readAsync(folders, false);
    const detached = new RefSnapshot(null, null, orphan.refs, null);
    const switched = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.switchBranchMethod, UndoMode.Switch, detached, orphan);
    await assert.rejects(git.undoAsync(switched), GitRefusals.coded(UndoNotPossibleException, FailureCode.Refused));
  });

  test("undoes a write that deleted a ref by making it again, and passes on git's failure to put the index back", async () => {
    await repository.runGitAsync(["tag", "gone"]);
    const tagged = await snapshots.readAsync(folders, true);
    await repository.runGitAsync(["tag", "--delete", "gone"]);
    const deleted = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.resetMethod, UndoMode.Refs, tagged, await snapshots.readAsync(folders, true));

    await git.undoAsync(deleted);

    assert.equal(await git.idAsync("refs/tags/gone"), await git.idAsync("HEAD"));
    const now = await snapshots.readAsync(folders, true);
    const missing = new RefSnapshot(now.branch, now.head, now.refs, "0".repeat(40));
    const staged = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.stageMethod, UndoMode.Index, missing, now);
    await assert.rejects(git.undoAsync(staged), GitRefusals.coded(GitFailedException, FailureCode.Unavailable));
  });

  test("undoes a rename of the checked-out branch by renaming it back, so HEAD and its upstream follow it", async () => {
    await repository.runGitAsync(["config", "branch.main.remote", "origin"]);
    const renamed = await git.writeAsync(new RefWriter(runner, GitNames.renameBranchMethod, ["branch", "--move", "main", "trunk"], "branch", null, null, ["main", "trunk"]));
    assert.equal(await git.branchAsync(), "trunk");

    await git.undoAsync(renamed);

    assert.equal(await git.branchAsync(), "main");
    assert.equal((await repository.runGitAsync(["config", "branch.main.remote"])).trim(), "origin");
    assert.equal((await repository.runGitAsync(["branch", "--list", "trunk"])).trim(), "");
    assert.equal(await git.statusAsync(), "");
  });

  test("puts the refs back when a rename's entry moved no branch to rename back", async () => {
    const before = await snapshots.readAsync(folders, true);
    await repository.runGitAsync(["tag", "made"]);
    const entry = journal.record(folders.commonGitFolder, folders.gitFolder, GitNames.renameBranchMethod, UndoMode.Refs, before, await snapshots.readAsync(folders, true));

    await git.undoAsync(entry);

    assert.equal((await repository.runGitAsync(["tag", "--list", "made"])).trim(), "");
  });

  test("tells an agent's undo of a deleted branch that its settings don't come back", async () => {
    await repository.runGitAsync(["branch", "spare"]);
    const deleted = await git.writeAsync(new RefWriter(runner, GitNames.deleteBranchMethod, ["branch", "-d", "spare"], "branch", null, null, ["spare"]));
    const request = await new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, deleted.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual(request?.details.at(-1), { label: "Note", kind: PermissionDetailKind.Text,
      value: "The branch comes back at its commit, but its upstream and other settings were removed with it and don't come back." });
  });

  test("asks an agent's undo as High risk, once, naming the method and each ref it puts back", async () => {
    const first = await git.idAsync("HEAD");
    const commit = await git.commitAsync("c.txt");
    const request = await new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, commit.id).requestAsync(folders, await statuses.readAsync(folders), null);
    const after = await git.idAsync("HEAD");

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
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt", "new.txt"], store, unlogged));
    const discarded = await git.statusAsync();
    await repository.writeAsync("b.txt", "later\n");
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
      await repository.writeAsync("new.txt", "new\n");
    };

    await git.undoAsync(discard);

    assert.deepEqual([discard.undo, discard.checkpoint, discard.paths, discarded], [UndoMode.Checkpoint, FakeCheckpoints.id, ["a.txt", "new.txt"], ""]);
    assert.deepEqual(fake.previews.map(t => [t.checkpoint, t.paths, t.folder.path]), [[FakeCheckpoints.id, ["a.txt", "new.txt"], folders.top]]);
    assert.deepEqual([await git.statusAsync(), journal.find(folders.commonGitFolder, discard.id)], [" M a.txt\n?? b.txt\n?? new.txt\n", null]);
  });

  test("undoes a discard though another branch moved during it and again since, putting back only its paths and leaving that branch where it is now", async () => {
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    const main = await git.idAsync("main");
    const side = await git.idAsync("side");
    await repository.writeAsync("a.txt", "edited\n");
    fake.onCapture = async () => {
      await repository.runGitAsync(["update-ref", "refs/heads/side", main]);
    };
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    await repository.runGitAsync(["update-ref", "refs/heads/side", side]);
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
    };

    await git.undoAsync(discard);

    assert.deepEqual(discard.moves.map(t => t.name), ["refs/heads/side"]);
    assert.deepEqual([fake.restores.length, await git.statusAsync(), await git.idAsync("side"), journal.find(folders.commonGitFolder, discard.id)], [1, " M a.txt\n", side, null]);
  });

  test("undoes a discard of a file with staged changes, which the discard leaves staged, though another file changed after the status the undo was based on", async () => {
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    await repository.writeAsync("a.txt", "staged\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const basedOn = (await statuses.readAsync(folders)).fingerprint;
    await repository.writeAsync("b.txt", "later\n");
    fake.onRestore = async () => {
      await repository.writeAsync("a.txt", "edited\n");
    };

    await writes.runAsync(folders, basedOn, new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, discard.id), null);

    assert.deepEqual([fake.restores.length, await git.statusAsync(), journal.find(folders.commonGitFolder, discard.id)], [1, "MM a.txt\n?? b.txt\n", null]);
  });

  test("refuses to undo a discard once a path it put back changed since, saying why, restoring nothing and keeping its entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    await repository.writeAsync("a.txt", "edited again\n");
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));

    await assert.rejects(git.undoAsync(discard), (error: unknown) => error instanceof UndoPathsChangedException && error.code === FailureCode.Stale
      && error.message === "A file the discard put back has changed since, so undoing the discard would lose that change. Nothing was undone.");

    assert.deepEqual([fake.previews.length, fake.restores.length, await git.statusAsync(), journal.find(folders.commonGitFolder, discard.id)?.id], [0, 0, " M a.txt\n", discard.id]);
  });

  test("refuses to undo a discard when a path it put back changes while the checkpoint's preview runs, restoring nothing and keeping the change and the entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.onPreview = () => repository.writeAsync("a.txt", "edited during the preview\n");

    await assert.rejects(git.undoAsync(discard), GitRefusals.coded(UndoPathsChangedException, FailureCode.Stale));

    assert.deepEqual([fake.previews.length, fake.restores.length, await readFile(path.join(repository.folder, "a.txt"), "utf8"), journal.find(folders.commonGitFolder, discard.id)?.id],
      [1, 0, "edited during the preview\n", discard.id]);
  });

  test("refuses a discard's undo once its checkpoint is gone, restoring nothing, and drops its entry so Undo no longer offers it", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.preview = new PreviewResult(PreviewOutcome.CheckpointMissing, null);

    await assert.rejects(git.undoAsync(discard), GitRefusals.coded(CheckpointGoneException, FailureCode.Refused));

    assert.deepEqual([fake.restores.length, await git.statusAsync(), journal.find(folders.commonGitFolder, discard.id)], [0, "", null]);
  });

  test("keeps a discard's entry when its restore fails for any other reason, so its undo can be tried again", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    const fake = checkpoints;
    assert.ok(!Object.isNull(fake));
    fake.restore = new RestoreResult(RestoreOutcome.LowDiskSpace, null, null);

    await assert.rejects(git.undoAsync(discard), GitRefusals.coded(CheckpointFailedException, FailureCode.Unavailable));

    assert.equal(journal.find(folders.commonGitFolder, discard.id)?.id, discard.id);
  });

  test("can't undo a discard once the checkpoints module is off, and keeps its entry", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));
    checkpoints = null;

    await assert.rejects(git.undoAsync(discard), (error: unknown) => error instanceof UndoNotPossibleException && error.code === FailureCode.Refused
      && error.message === "The checkpoints module is off, so this write can't be undone now. Nothing was undone: turn checkpoints on, then undo again.");

    assert.equal(journal.find(folders.commonGitFolder, discard.id)?.id, discard.id);
  });

  test("asks an agent's undo of a discard naming the paths it puts back", async () => {
    await repository.writeAsync("a.txt", "edited\n");
    const discard = await git.writeAsync(new DiscardWriter(runner, ["a.txt"], store, unlogged));

    const request = await new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, discard.id).requestAsync(folders, await statuses.readAsync(folders), null);

    assert.deepEqual(request?.details, [{ label: "Paths", kind: PermissionDetailKind.Code, value: "a.txt" }]);
  });

  test("undoes a write that moved HEAD only in its own worktree, though another worktree of the repository is detached at the same commit, and a branch made at a commit from either", async () => {
    await repository.runGitAsync(["switch", "--quiet", "--detach"]);
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "--detach", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    const commit = await git.commitAsync("c.txt");
    const made = await git.idAsync("HEAD");
    await repository.runGitAsync(["-C", other, "switch", "--quiet", "--detach", made]);
    const at = await git.writeAsync(new BranchAtWriter(runner, "at-side", await git.idAsync("side")));

    await assert.rejects(git.undoInAsync(otherFolders, commit), GitRefusals.coded(UndoOtherWorktreeException, FailureCode.Refused));
    const heads = [(await repository.runGitAsync(["-C", other, "rev-parse", "HEAD"])).trim(), await git.idAsync("HEAD")];
    await git.undoInAsync(otherFolders, at);
    await git.undoAsync(commit);

    assert.deepEqual([heads, await repository.runGitAsync(["branch", "--list", "at-side"]), (await repository.runGitAsync(["-C", other, "rev-parse", "HEAD"])).trim(), await git.statusAsync()],
      [[made, made], "", made, "A  c.txt\n"]);
  });

  test("undoes a branch made at a commit from a worktree on another branch, since the write moved no HEAD", async () => {
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "-b", "elsewhere", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    const at = await git.writeAsync(new BranchAtWriter(runner, "at-side", await git.idAsync("side")));

    await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, at.id), null);

    assert.equal(await repository.runGitAsync(["branch", "--list", "at-side"]), "");
  });

  test("refuses to undo a branch made at a commit once the worktree the undo runs in has switched to it, from that worktree or another on that branch", async () => {
    const at = await git.writeAsync(new BranchAtWriter(runner, "at-side", await git.idAsync("side")));
    await repository.runGitAsync(["switch", "--quiet", "at-side"]);
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "-b", "elsewhere", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);

    await assert.rejects(git.undoAsync(at), (error: unknown) => error instanceof UndoBranchCheckedOutException);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.runGitAsync(["-C", other, "switch", "--quiet", "at-side"]);
    await assert.rejects(writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, at.id), null),
      (error: unknown) => error instanceof UndoBranchCheckedOutException);

    assert.equal((await repository.runGitAsync(["rev-parse", "at-side"])).trim(), await git.idAsync("side"));
  });

  test("refuses to undo a branch one worktree made at a commit while another has it checked out, naming that worktree, and undoes it once that worktree has left it", async () => {
    const other = path.join(path.dirname(repository.folder), "other");
    await repository.runGitAsync(["worktree", "add", "--quiet", "--detach", other, "HEAD"]);
    const otherFolders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(other);
    await writes.runAsync(otherFolders, (await statuses.readAsync(otherFolders)).fingerprint, new BranchAtWriter(runner, "side-copy", await git.idAsync("HEAD")), null);
    const made = journal.read(otherFolders.commonGitFolder).entries.at(-1);
    assert.ok(!Object.isUndefined(made));
    await repository.runGitAsync(["switch", "--quiet", "side-copy"]);

    const refusal: unknown = await git.undoInAsync(otherFolders, made).then(() => null, (error: unknown) => error);
    const kept = await repository.runGitAsync(["branch", "--list", "side-copy"]);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await git.undoInAsync(otherFolders, made);

    assert.ok(refusal instanceof UndoBranchCheckedOutException);
    assert.deepEqual([refusal.branch, await realpath(refusal.worktree), refusal.code, kept, await repository.runGitAsync(["branch", "--list", "side-copy"])],
      ["side-copy", await realpath(repository.folder), FailureCode.Refused, "* side-copy\n", ""]);
  });
});
