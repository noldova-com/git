/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, mkdir, readdir, readFile, rename, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import { ConflictResolution, DiffScope, DiffScopeKind, FailureCode, GitChangeParams, GitNames, GitSeenRepository, GitShownFile, type GitStatus, OperationKind, RebaseAction, RebaseStep, ResetMode, UndoMode } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { Access } from "../../src/enums/access.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { OperationLeftException } from "../../src/exceptions/operation-left.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import { StashGoneException } from "../../src/exceptions/stash-gone.exception.ts";
import { SwitchNoBranchException } from "../../src/exceptions/switch-no-branch.exception.ts";
import { UndoMovedException } from "../../src/exceptions/undo-moved.exception.ts";
import { UndoPathsChangedException } from "../../src/exceptions/undo-paths-changed.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { ChosenRef } from "../../src/models/chosen-ref.ts";
import { GitVersion } from "../../src/models/git-version.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { StepLog } from "../../src/models/step-log.ts";
import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { BranchAtWriter } from "../../src/services/branch-at.writer.ts";
import { BranchCreateWriter } from "../../src/services/branch-create.writer.ts";
import { BranchSwitchWriter } from "../../src/services/branch-switch.writer.ts";
import { ChangeWriter } from "../../src/services/change.writer.ts";
import { CheckoutRisksReader } from "../../src/services/checkout-risks.reader.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { CommitWriter } from "../../src/services/commit.writer.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { FetchWriter } from "../../src/services/fetch.writer.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { FilePresence } from "../../src/services/file-presence.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import { OperationWriter } from "../../src/services/operation.writer.ts";
import { PickWriter } from "../../src/services/pick.writer.ts";
import { PullWriter } from "../../src/services/pull.writer.ts";
import { PushWriter } from "../../src/services/push.writer.ts";
import { RebaseWriter } from "../../src/services/rebase.writer.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RefWriter } from "../../src/services/ref.writer.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { ResetWriter } from "../../src/services/reset.writer.ts";
import { ResolveConflictWriter } from "../../src/services/resolve-conflict.writer.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import { SessionBranches } from "../../src/services/session-branches.ts";
import { ShownFileCheck } from "../../src/services/shown-file.check.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StashEntryWriter } from "../../src/services/stash-entry.writer.ts";
import { StashWriter } from "../../src/services/stash.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { WriteGuard } from "../../src/services/write-guard.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "./clean-ups.fixture.ts";
import { DesktopStorage } from "./desktop-storage.fixture.ts";
import { DesktopFixture } from "./desktop.fixture.ts";
import { FakeCheckpoints } from "./fake-checkpoints.fixture.ts";
import { RepositoryFixture } from "./repository.fixture.ts";
import { SavedRepository } from "./saved-repository.fixture.ts";
import { SettingsAnswers } from "./settings-answers.fixture.ts";
import { SteppedRunner } from "./stepped-runner.fixture.ts";
import { WriteWorks } from "./write-works.fixture.ts";

// A write with what one of its steps relies on: each change is made right before that step's last comparison, by another program.
interface ILastMoment {
  // As the table of ARCHITECTURE.md calls it, which also names every value in `changes`.
  readonly name: string;
  readonly method: string;
  // Which of the write's steps the change comes before, from 1: a run of git that changes the repository, or a change the writer makes itself.
  readonly at: number;
  // How many of git's runs that change the repository come before that step, where it isn't every step before it.
  readonly ran?: number;
  // Whether the Checkpoints module is there, for a write that asks for it, which runs once for each. A write that never asks runs once.
  readonly checkpoints?: readonly boolean[];
  // The values the window sends along, which are compared with what is there before the writer's first read too.
  readonly sent?: readonly string[];
  readonly code: FailureCode;
  // What the failure has to say, where it says more than that something moved.
  readonly text?: string;
  readonly prepareAsync: () => Promise<IGitWrite>;
  readonly changes: Readonly<Record<string, () => Promise<unknown>>>;
}

const LATER = "later\n";
const BOTH = [true, false] as const;
// What the table of ARCHITECTURE.md says for the three values nearly every write compares.
const HEAD_VALUES = ["the commit", "the branch at the same commit", "the operation in progress"] as const;

// The values the document says each step compares.
const readDocumentAsync = async (): Promise<Readonly<Record<string, readonly string[]>>> => {
  const lines = (await readFile(new URL("../../../../documents/ARCHITECTURE.md", import.meta.url), "utf8")).split(/\r?\n/v);
  const first = lines.indexOf("| Step of a write | Compared right before it |") + 2;
  const rows = lines.slice(first, lines.indexOf("", first)).map(t => t.split("|").slice(1, -1).map(u => u.trim()));
  return Object.fromEntries(rows.flatMap(([steps = "", values = ""]) =>
    steps.split("; ").map(t => [t, values.split("; ").flatMap(u => u === "HEAD" ? HEAD_VALUES : [u]).sort()] as const)));
};

// The cases of ARCHITECTURE.md's table run in parts, one to a test file, so the files run beside each other: each starts git many times, which takes long on Windows.
// Part 0 has what the table can't say: that no case is missing, orders of more than one change, answers git fails to give, the operation a failed write leaves, and what has no undo.
export class LastMoments {
  private static readonly tableParts: number = 3;
  // What git keeps besides the objects: the refs and their logs, the index, the settings, and the files an operation in progress has.
  private static readonly KEPT: RegExp = /^(?:[A-Z_]*HEAD|index|config|packed-refs|(?:refs|logs|rebase-merge|rebase-apply|sequencer)\/.+)$/v;

  public static describe(part: number): void {
    describe("A value a write relies on that changes right before git starts", () => {
      LastMoments.defineAll(part);
    });
  }

  private static defineAll(part: number): void {
    let saved: SavedRepository;
    let settings: SettingsAnswers;
    let storage: DesktopStorage;
    let repository: RepositoryFixture;
    let desktop: DesktopFixture;
    let runner: SteppedRunner;
    let journal: Journal;
    let statuses: StatusReader;
    let reader: RepositoryReader;
    let writes: WriteRunner;
    let folders: RepositoryFolders;
    let fake: FakeCheckpoints;
    let checkpoints: CheckpointStore;
    let hasCheckpoints: boolean;
    let asked: number;
    let steps: number;
    let onStep: ((count: number) => Promise<unknown>) | null;
    let hooks: HooksReader;
    let filters: FilterOptionsReader;
    let risks: CheckoutRisksReader;
    let remote: string;
    let started: string[][];
    const cleanUps: CleanUps = new CleanUps();
    const lastCleanUps: CleanUps = new CleanUps();

    const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();
    const fileOf = (name: string): string => path.join(repository.folder, name);
    const commitAsync = async (message: string, parent: string = "HEAD"): Promise<string> => await gitAsync("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message);
    const moveAsync = async (ref: string): Promise<unknown> => await gitAsync("update-ref", ref, await commitAsync("Moved", ref));
    const stageAsync = async (): Promise<void> => {
      await repository.writeAsync("staged.txt", "staged\n");
      await gitAsync("add", "staged.txt");
    };

    // Everything of the repository and its files that a write may change, read without git.
    const pictureAsync = async (): Promise<readonly unknown[]> => {
      const names = (await readdir(repository.folder, { withFileTypes: true })).filter(t => t.isFile()).map(t => t.name).sort();
      const kept = (await readdir(repository.gitFolder, { recursive: true, withFileTypes: true })).filter(t => t.isFile()).map(t => path.join(t.parentPath, t.name))
        .filter(t => LastMoments.KEPT.test(path.relative(repository.gitFolder, t).replaceAll(path.sep, "/"))).sort();
      return await Promise.all([...kept, ...names.map(t => fileOf(t))].map(async t => [path.relative(repository.root, t), (await readFile(t)).toString("latin1")]));
    };

    beforeAll(async () => {
      repository = await RepositoryFixture.createAsync();
      lastCleanUps.add(() => repository.disposeAsync());
      storage = await DesktopStorage.createAsync();
      lastCleanUps.add(() => storage.disposeAsync());
      remote = path.join(repository.root, "remote.git");
      await repository.writeAsync("c.txt", "c\n");
      await gitAsync("add", "c.txt");
      await gitAsync("commit", "--quiet", "-m", "Add c");
      await gitAsync("clone", "--quiet", "--bare", repository.folder, remote);
      await gitAsync("remote", "add", "origin", remote);
      await gitAsync("fetch", "--quiet", "origin");
      saved = await SavedRepository.createAsync(repository);
      lastCleanUps.add(() => saved.disposeAsync());
      settings = new SettingsAnswers(repository);
    });

    afterAll(async () => {
      await lastCleanUps.runAsync();
    });

    beforeEach(async () => {
      await saved.restoreAsync();
      desktop = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
      cleanUps.add(() => desktop.disposeAsync());
      // The copied files have other times than the index has for them.
      await gitAsync("update-index", "--refresh");
      started = [];
      runner = new SteppedRunner({ startProcessAsync: async request => {
        started.push([...request.arguments]);
        return await desktop.context.startProcessAsync(request);
      } });
      runner.knownSettings = settings;
      statuses = new StatusReader(runner, AppDatabases.none);
      reader = new RepositoryReader(runner, new GitVersionReader(runner));
      folders = await reader.readAsync(repository.folder);
      journal = new Journal();
      writes = new WriteRunner(statuses, new RefSnapshotReader(runner, desktop.context), journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
      fake = new FakeCheckpoints();
      hasCheckpoints = true;
      asked = 0;
      checkpoints = new CheckpointStore(() => {
        asked++;
        return hasCheckpoints ? fake : null;
      });
      steps = 0;
      onStep = null;
      const requireAsync = WriteGuard.requireAsync.bind(WriteGuard);
      vi.spyOn(WriteGuard, "requireAsync").mockImplementation(async (compare, isPreparing) => {
        steps++;
        await onStep?.(steps);
        await requireAsync(compare, isPreparing);
      });
      hooks = new HooksReader(runner, AppDatabases.none);
      filters = new FilterOptionsReader(runner);
      risks = new CheckoutRisksReader(hooks, filters);
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await cleanUps.runAsync();
    });

    const startedWrites = (): number => started.filter(t => runner.given.some(u => t.slice(-u.length).join("\n") === u.join("\n"))).length;
    const runAsync = async (write: IGitWrite, seenOf: (status: GitStatus) => GitSeenRepository | null = () => null): Promise<unknown> => {
      const status = await statuses.readAsync(folders);
      runner.restart();
      started = [];
      [steps, asked] = [0, 0];
      return await writes.runAsync(folders, status.fingerprint, write, null, undefined, undefined, await reader.boundToAsync(folders.top, folders), seenOf(status))
        .then(() => null, (error: unknown) => error);
    };
    const undoAsync = async (write: IGitWrite): Promise<IGitWrite> => {
      assert.equal(await runAsync(write), null);
      return new UndoWriter(runner, AppDatabases.none, new RefSnapshotReader(runner, desktop.context), journal, checkpoints, journal.read(folders.commonGitFolder).entries.at(-1)?.id ?? "");
    };
    const conflictAsync = async (isDeleted: boolean = false): Promise<void> => {
      const start = await gitAsync("rev-parse", "HEAD");
      if (isDeleted)
        await gitAsync("rm", "--quiet", "a.txt");
      else
        await repository.writeAsync("a.txt", "theirs\n");
      await gitAsync("commit", "--quiet", "--all", "-m", "Theirs");
      const theirs = await gitAsync("rev-parse", "HEAD");
      await gitAsync("reset", "--quiet", "--hard", start);
      await repository.writeAsync("a.txt", "ours\n");
      await gitAsync("commit", "--quiet", "--all", "-m", "Ours");
      await assert.rejects(gitAsync("merge", "--quiet", theirs));
    };
    const resolve = (resolution: ConflictResolution): IGitWrite =>
      new ResolveConflictWriter(runner, AppDatabases.none, hooks, filters, "a.txt", resolution, resolution === ConflictResolution.Text ? "resolved\n" : null);
    const stashAsync = async (): Promise<string> => {
      await repository.writeAsync("a.txt", "stashed\n");
      await gitAsync("stash", "push", "--quiet");
      return await gitAsync("rev-parse", "refs/stash");
    };
    const branchAsync = async (): Promise<void> => {
      await gitAsync("branch", "aside");
      await gitAsync("symbolic-ref", "HEAD", "refs/heads/aside");
    };
    const operationAsync = async (): Promise<void> => await writeFile(path.join(repository.gitFolder, "REVERT_HEAD"), `${await gitAsync("rev-parse", "HEAD")}\n`);
    const stageTextAsync = async (file: string): Promise<void> => {
      const blob = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], LATER)).trim();
      await gitAsync("update-index", "--cacheinfo", `100644,${blob},${file}`);
    };
    const versionAsync = async (): Promise<void> => {
      const blob = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], LATER)).trim();
      await repository.runGitAsync(["update-index", "--index-info"], `100644 ${blob} 2\ta.txt\n`);
    };
    // A folder with a file in it, in the place of the file.
    const blockAsync = async (): Promise<void> => {
      await mkdir(fileOf("a.txt"));
      await repository.writeAsync("a.txt/b.txt", LATER);
    };
    const checkOutAsync = async (): Promise<unknown> => await gitAsync("worktree", "add", "--quiet", path.join(repository.root, "linked"), "topic");

    // A commit on top of HEAD that changes the file, with HEAD and the files as they were.
    const aheadAsync = async (file: string = "a.txt"): Promise<string> => {
      const start = await gitAsync("rev-parse", "HEAD");
      await repository.writeAsync(file, "ahead\n");
      await gitAsync("commit", "--quiet", "--all", "-m", "Ahead");
      const ahead = await gitAsync("rev-parse", "HEAD");
      await gitAsync("reset", "--quiet", "--hard", start);
      return ahead;
    };
    const pickConflictAsync = async (): Promise<void> => {
      const ahead = await aheadAsync();
      await repository.writeAsync("a.txt", "ours\n");
      await gitAsync("commit", "--quiet", "--all", "-m", "Ours");
      await assert.rejects(gitAsync("cherry-pick", ahead));
    };
    const trackAsync = async (): Promise<void> => {
      await gitAsync("branch", "--quiet", "--set-upstream-to=origin/main");
      await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
    };
    const discard = (...paths: string[]): IGitWrite => new DiscardWriter(runner, paths, checkpoints, new StepLog(() => 0, () => undefined));
    const stashEntryAsync = async (method: string): Promise<IGitWrite> => new StashEntryWriter(runner, AppDatabases.none, checkpoints, method, await stashAsync());
    const refWriter = (method: string, gitArguments: readonly string[], target: ChosenRef): IGitWrite =>
      new RefWriter(runner, method, gitArguments, method === GitNames.deleteTagMethod ? Resources.updateRefCommand : Resources.branchCommand, null, target,
        method === GitNames.renameBranchMethod ? gitArguments.slice(-2) : method === GitNames.deleteBranchMethod ? gitArguments.slice(-1) : []);

    const head: ILastMoment["changes"] = { "the commit": () => moveAsync("HEAD"), "the branch at the same commit": branchAsync, "the operation in progress": operationAsync };
    const index: ILastMoment["changes"] = { ...head, "the index": stageAsync };
    const status: ILastMoment["changes"] = { ...index, "a file": () => repository.writeAsync("c.txt", LATER) };
    const upstream: ILastMoment["changes"] = {
      ...status, "the upstream's commit": () => moveAsync("refs/remotes/origin/main"), "the remote's address": () => gitAsync("remote", "set-url", "origin", path.join(repository.root, "other.git"))
    };
    const stashed: ILastMoment["changes"] = { ...index, "the stash's being there": () => gitAsync("stash", "drop", "--quiet") };
    const conflicted: ILastMoment["changes"] = { ...head, "the file": () => repository.writeAsync("a.txt", LATER), "its versions": versionAsync };
    const edited = "edited\n";
    const editAsync = async (isStaged: boolean): Promise<void> => {
      await repository.writeAsync("a.txt", edited);
      if (isStaged)
        await gitAsync("add", "a.txt");
    };
    const linkAsync = async (): Promise<void> => {
      await mkdir(fileOf("folder"));
      await repository.writeAsync("folder/f.txt", "f\n");
      await gitAsync("add", "folder");
      await gitAsync("commit", "--quiet", "-m", "Add folder");
      await rename(fileOf("folder"), path.join(repository.root, "folder"));
      await mkdir(path.join(repository.root, "empty"));
      await symlink(path.join(repository.root, "empty"), fileOf("folder"), "junction");
    };

    const MOMENTS: readonly ILastMoment[] = [
      {
        name: "a stage", method: GitNames.stageMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await editAsync(false);
          await repository.writeAsync("c.txt", edited);
          return new StageWriter(runner, hooks, filters, ["a.txt", "c.txt"]);
        },
        changes: index
      },
      {
        name: "a stage of the file a diff showed", method: GitNames.stageMethod, at: 1, code: FailureCode.Stale, sent: ["the file"],
        prepareAsync: async () => {
          await editAsync(false);
          return new StageWriter(runner, hooks, filters, ["a.txt"], false, null, undefined,
            new ShownFileCheck(new FileTextsReader(runner, AppDatabases.none), "a.txt", false, new GitShownFile(edited, false)));
        },
        changes: { ...index, "the file": () => repository.writeAsync("a.txt", LATER) }
      },
      {
        name: "a stage of files gone beyond a symbolic link", method: GitNames.stageMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await linkAsync();
          return new StageWriter(runner, hooks, filters, ["folder/f.txt"]);
        },
        changes: {
          ...index, "the link": async () => {
            await unlink(fileOf("folder"));
            await mkdir(fileOf("folder"));
            await repository.writeAsync("folder/f.txt", LATER);
          }
        }
      },
      {
        name: "the second part of a stage", method: GitNames.stageMethod, at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway("1 of 2 files were staged."),
        prepareAsync: async () => {
          await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));
          await repository.writeAsync("c.txt", edited);
          return new StageWriter(runner, hooks, filters, ["a.txt", "c.txt"]);
        },
        changes: { ...head, "what is staged for its files": () => stageTextAsync("c.txt") }
      },
      {
        name: "an unstage", method: GitNames.unstageMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await editAsync(true);
          return new UnstageWriter(runner, hooks, ["a.txt"]);
        },
        changes: index
      },
      ...[false, true].flatMap((isStaged): readonly ILastMoment[] => [
        {
          name: isStaged ? "an unstage of lines" : "a stage of lines", method: isStaged ? GitNames.unstageLinesMethod : GitNames.stageLinesMethod, at: 1, code: FailureCode.Stale,
          prepareAsync: async () => {
            await editAsync(isStaged);
            const { files } = await new DiffReader(runner).readAsync(repository.folder, new DiffScope(isStaged ? DiffScopeKind.Staged : DiffScopeKind.Worktree), ["a.txt"]);
            return new LinesWriter(runner, filters, "a.txt", [0, 1], files.flatMap(t => t.hunks), isStaged);
          },
          changes: index
        },
        {
          name: isStaged ? "an unstage of a change" : "a stage of a change", method: isStaged ? GitNames.unstageChangeMethod : GitNames.stageChangeMethod, at: 1, code: FailureCode.Stale,
          prepareAsync: async () => {
            await editAsync(isStaged);
            return new ChangeWriter(runner, AppDatabases.none, filters, new GitChangeParams(repository.folder, "a.txt", 0, 1, 0, 1, "a\n", edited, "f1"), isStaged);
          },
          changes: index
        }
      ]),
      ...[false, true].map((isAmend): ILastMoment => ({
        name: isAmend ? "an amend" : "a commit", method: isAmend ? GitNames.amendMethod : GitNames.commitMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await editAsync(true);
          return new CommitWriter(runner, hooks, "Message", isAmend);
        },
        changes: index
      })),
      {
        name: "a discard of a changed file", method: GitNames.discardMethod, at: 1, code: FailureCode.Refused, checkpoints: BOTH,
        prepareAsync: async () => {
          await editAsync(false);
          return discard("a.txt");
        },
        changes: { "the file": () => repository.writeAsync("a.txt", LATER), "what is staged for the file": () => stageTextAsync("a.txt") }
      },
      {
        name: "a discard of a deleted file", method: GitNames.discardMethod, at: 1, code: FailureCode.Refused, checkpoints: BOTH,
        prepareAsync: async () => {
          await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));
          return discard("a.txt");
        },
        changes: { "the file's being gone": () => repository.writeAsync("a.txt", LATER), "what is staged for the file": () => stageTextAsync("a.txt"), "the room for the file": blockAsync }
      },
      {
        name: "a discard of a new file", method: GitNames.discardMethod, at: 1, code: FailureCode.Refused, checkpoints: BOTH,
        prepareAsync: async () => {
          await repository.writeAsync("new.txt", "new\n");
          return discard("new.txt");
        },
        changes: { "the file": () => repository.writeAsync("new.txt", LATER) }
      },
      {
        name: "the second part of a discard", method: GitNames.discardMethod, at: 2, code: FailureCode.Refused, checkpoints: BOTH,
        prepareAsync: async () => {
          await repository.writeAsync("new.txt", "new\n");
          await editAsync(false);
          return discard("new.txt", "a.txt");
        },
        changes: { "the file": () => repository.writeAsync("a.txt", LATER), "what is staged for the file": () => stageTextAsync("a.txt") }
      },
      {
        name: "a new branch", method: GitNames.createBranchMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: () => Promise.resolve(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
        changes: status
      },
      {
        name: "a new branch at a commit", method: GitNames.createBranchAtMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD")),
        changes: head
      },
      {
        name: "a new tag", method: GitNames.createTagMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => new RefWriter(runner, GitNames.createTagMethod, [...Resources.createTagArguments, "refs/tags/v1", await gitAsync("rev-parse", "HEAD"), Resources.noOldValue],
          Resources.updateRefCommand, null),
        changes: head
      },
      ...[1, 2].map((at): ILastMoment => ({
        name: at === 1 ? "a rebase" : "a rebase after the messages it prepares", method: GitNames.rebaseMethod, at, code: FailureCode.Stale,
        prepareAsync: async () => {
          const onto = await commitAsync("Elsewhere");
          const first = await commitAsync("First");
          const second = await commitAsync("Second", first);
          await gitAsync("update-ref", "HEAD", second);
          await gitAsync("branch", "stacked", first);
          return new RebaseWriter(runner, hooks, onto,
            [at === 1 ? new RebaseStep(first, RebaseAction.Pick, null) : new RebaseStep(first, RebaseAction.Reword, "Reworded"), new RebaseStep(second, RebaseAction.Pick, null)], true);
        },
        changes: { ...index, "a stacked branch": () => gitAsync("update-ref", "refs/heads/stacked", "HEAD"), "a stacked branch's being there": () => gitAsync("branch", "another", "HEAD^") }
      })),
      ...[GitNames.mergeMethod, GitNames.cherryPickMethod, GitNames.revertMethod].map((method): ILastMoment => ({
        name: method === GitNames.mergeMethod ? "a merge" : method === GitNames.revertMethod ? "a revert" : "a cherry-pick", method, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => new PickWriter(runner, hooks, method, method === GitNames.revertMethod ? await gitAsync("rev-parse", "HEAD") : await aheadAsync()),
        changes: { ...status, "a file": () => repository.writeAsync("new.txt", LATER) }
      })),
      ...[ResetMode.Mixed, null].map((mode): ILastMoment => ({
        name: Object.isNull(mode) ? "an undo of the last commit" : "a reset", method: Object.isNull(mode) ? GitNames.undoCommitMethod : GitNames.resetMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => new ResetWriter(runner, mode ?? ResetMode.Soft, Object.isNull(mode) ? null : await gitAsync("rev-parse", "HEAD^")),
        changes: index
      })),
      ...[GitNames.continueOperationMethod, GitNames.abortOperationMethod, GitNames.skipOperationMethod].map((method): ILastMoment => ({
        name: method === GitNames.continueOperationMethod ? "going on with an operation" : method === GitNames.abortOperationMethod ? "an abort of an operation" : "a skip of an operation's step",
        method, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await pickConflictAsync();
          if (method === GitNames.continueOperationMethod) {
            await repository.writeAsync("a.txt", "resolved\n");
            await gitAsync("add", "a.txt");
          }
          return new OperationWriter(runner, hooks, method);
        },
        changes: status
      })),
      {
        name: "a resolution with one side", method: GitNames.resolveConflictMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await conflictAsync();
          return resolve(ConflictResolution.Theirs);
        },
        changes: conflicted
      },
      {
        name: "a resolution by deleting", method: GitNames.resolveConflictMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await conflictAsync(true);
          return resolve(ConflictResolution.Delete);
        },
        changes: conflicted
      },
      {
        name: "a resolution with a text", method: GitNames.resolveConflictMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await conflictAsync();
          return resolve(ConflictResolution.Text);
        },
        changes: conflicted
      },
      {
        name: "the mark after a resolution with one side", method: GitNames.resolveConflictMethod, at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.resolvedNotStaged),
        prepareAsync: async () => {
          await conflictAsync();
          return resolve(ConflictResolution.Ours);
        },
        changes: conflicted
      },
      {
        name: "the mark after a resolution with a text", method: GitNames.resolveConflictMethod, at: 2, ran: 0, code: FailureCode.Refused,
        text: Resources.formatStoppedPartway(Resources.resolvedNotStaged),
        prepareAsync: async () => {
          await conflictAsync();
          return resolve(ConflictResolution.Text);
        },
        changes: { ...conflicted, "the file's being there": () => rename(fileOf("a.txt"), path.join(repository.root, "a.txt")) }
      },
      {
        name: "a save", method: GitNames.saveFileMethod, at: 1, code: FailureCode.Stale, sent: ["the file"],
        prepareAsync: () => Promise.resolve(new SaveFileWriter(new FileCopier(desktop.context, process.platform), AppDatabases.none, "a.txt", "saved\n", "a\n")),
        changes: { "the file": () => repository.writeAsync("a.txt", LATER) }
      },
      {
        name: "a stash", method: GitNames.stashMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await editAsync(false);
          return new StashWriter(runner, null, false);
        },
        changes: status
      },
      {
        name: "a stash of a deleted file", method: GitNames.stashMethod, at: 1, code: FailureCode.Refused,
        prepareAsync: async () => {
          await mkdir(fileOf("folder"));
          await repository.writeAsync("folder/a.txt", "a\n");
          await gitAsync("add", "folder");
          await gitAsync("commit", "--quiet", "-m", "Add a folder");
          await writeFile(path.join(repository.gitFolder, "info", "exclude"), "folder\n");
          await rename(fileOf("folder"), path.join(repository.root, "folder"));
          return new StashWriter(runner, null, false);
        },
        changes: {
          "the room for the file": () => repository.writeAsync("folder", LATER)
        }
      },
      ...[GitNames.stashApplyMethod, GitNames.stashPopMethod].map((method): ILastMoment => ({
        name: method === GitNames.stashPopMethod ? "a popped stash" : "an applied stash", method, at: 1, code: FailureCode.Stale, checkpoints: BOTH, sent: ["the stash's being there"],
        prepareAsync: async () => await stashEntryAsync(method),
        changes: { ...stashed, "a file it changes": () => repository.writeAsync("a.txt", LATER) }
      })),
      {
        name: "an applied stash with a new file", method: GitNames.stashApplyMethod, at: 1, code: FailureCode.Stale, checkpoints: BOTH,
        prepareAsync: async () => {
          await repository.writeAsync("new.txt", "new\n");
          await gitAsync("stash", "push", "--quiet", "--include-untracked");
          return new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashApplyMethod, await gitAsync("rev-parse", "refs/stash"));
        },
        changes: { "the new file's absence": () => repository.writeAsync("new.txt", LATER) }
      },
      {
        name: "a stash's drop", method: GitNames.stashDropMethod, at: 1, code: FailureCode.Stale, sent: ["the stash's being there"],
        prepareAsync: async () => await stashEntryAsync(GitNames.stashDropMethod),
        changes: { ...head, "the stash's being there": () => gitAsync("stash", "drop", "--quiet") }
      },
      {
        name: "a switch", method: GitNames.switchBranchMethod, at: 1, code: FailureCode.Stale, sent: ["the branch's commit", "the branch's being there"],
        prepareAsync: async () => {
          await gitAsync("branch", "topic");
          await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
          return new BranchSwitchWriter(runner, risks, "topic", await gitAsync("rev-parse", "HEAD"));
        },
        changes: { ...status, "the branch's commit": () => moveAsync("refs/heads/topic"), "the branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic") }
      },
      {
        name: "a switch to a remote's branch", method: GitNames.switchBranchMethod, at: 1, code: FailureCode.Stale,
        sent: ["the remote branch's commit", "the remote branch's being there", "the local branch's absence"],
        prepareAsync: async () => {
          await gitAsync("remote", "add", "second", remote);
          await gitAsync("config", "checkout.defaultRemote", "origin");
          await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD^");
          await gitAsync("update-ref", "refs/remotes/second/topic", "HEAD");
          return new BranchSwitchWriter(runner, risks, "topic", await gitAsync("rev-parse", "HEAD"), "second/topic");
        },
        changes: {
          ...status, "the remote branch's commit": () => moveAsync("refs/remotes/second/topic"), "the remote branch's being there": () => gitAsync("update-ref", "-d", "refs/remotes/second/topic"),
          "the local branch's absence": () => gitAsync("branch", "topic")
        }
      },
      {
        name: "a switch to the only remote's branch of a name", method: GitNames.switchBranchMethod, at: 1, code: FailureCode.Refused,
        prepareAsync: async () => {
          await gitAsync("remote", "add", "second", remote);
          await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
          return new BranchSwitchWriter(runner, risks, "topic");
        },
        changes: {
          "another remote's lack of one": () => gitAsync("update-ref", "refs/remotes/second/topic", "HEAD"), "the remote branch's being there": () => gitAsync("update-ref", "-d", "refs/remotes/origin/topic")
        }
      },
      {
        name: "a branch's new name", method: GitNames.renameBranchMethod, at: 1, code: FailureCode.Stale, sent: ["the branch's commit", "the branch's being there"],
        prepareAsync: async () => {
          await gitAsync("branch", "topic");
          return refWriter(GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], new ChosenRef("refs/heads/topic", await gitAsync("rev-parse", "topic")));
        },
        changes: { ...head, "the branch's commit": () => moveAsync("refs/heads/topic"), "the branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic") }
      },
      {
        name: "a branch's deletion", method: GitNames.deleteBranchMethod, at: 1, code: FailureCode.Stale, sent: ["the branch's commit", "the branch's being there"],
        prepareAsync: async () => {
          await gitAsync("branch", "topic");
          return refWriter(GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], new ChosenRef("refs/heads/topic", await gitAsync("rev-parse", "topic")));
        },
        changes: { ...head, "the branch's commit": () => gitAsync("update-ref", "refs/heads/topic", "HEAD^"), "the branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic") }
      },
      {
        name: "a tag's deletion", method: GitNames.deleteTagMethod, at: 1, code: FailureCode.Stale, sent: ["the tag's object at the same commit", "the tag's being there"],
        prepareAsync: async () => {
          await gitAsync("tag", "--annotate", "--message", "First", "v1");
          return refWriter(GitNames.deleteTagMethod, [...Resources.deleteTagArguments, "refs/tags/v1"],
            new ChosenRef("refs/tags/v1", await gitAsync("rev-parse", "HEAD"), true, await gitAsync("rev-parse", "refs/tags/v1")));
        },
        changes: {
          ...head, "the tag's object at the same commit": () => gitAsync("tag", "--annotate", "--force", "--message", "Second", "v1", "HEAD"), "the tag's being there": () => gitAsync("tag", "--delete", "v1")
        }
      },
      {
        name: "a fetch", method: GitNames.fetchMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await trackAsync();
          return new FetchWriter(runner);
        },
        changes: upstream
      },
      {
        name: "a fetch of every remote", method: GitNames.fetchMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await gitAsync("remote", "add", "second", remote);
          return new FetchWriter(runner, true);
        },
        changes: { ...status, "another remote's address": () => gitAsync("remote", "set-url", "second", path.join(repository.root, "other.git")) }
      },
      {
        name: "a pull", method: GitNames.pullMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await gitAsync("branch", "--quiet", "--set-upstream-to=origin/main");
          return new PullWriter(runner, risks);
        },
        changes: upstream
      },
      {
        name: "a push", method: GitNames.pushMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await trackAsync();
          return new PushWriter(runner, hooks, new SessionBranches());
        },
        changes: upstream
      },
      {
        name: "a force push", method: GitNames.forcePushMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await trackAsync();
          return new PushWriter(runner, hooks, new SessionBranches(), await gitAsync("rev-parse", "origin/main"));
        },
        changes: upstream
      },
      ...[2, 3].map((at): ILastMoment => ({
        name: `the ${at === 2 ? "remote" : "branch there"} set as the upstream after a push`, method: GitNames.pushMethod, at, code: FailureCode.Unavailable, text: Resources.formatUpstreamNotSet(Resources.statusMoved),
        prepareAsync: async () => {
          await gitAsync("switch", "--quiet", "--create", "topic");
          await gitAsync("update-ref", "HEAD", await commitAsync("Topic"));
          return new PushWriter(runner, hooks, new SessionBranches());
        },
        changes: {
          "the branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic"), "the branch's remote": () => gitAsync("config", "branch.topic.remote", "second"),
          "the branch's branch there": () => gitAsync("config", "branch.topic.merge", "refs/heads/another")
        }
      })),
      {
        name: "an undo of a new branch", method: GitNames.undoMethod, at: 1, code: FailureCode.Refused,
        prepareAsync: async () => await undoAsync(new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD"))),
        changes: { "that no worktree has the branch": checkOutAsync }
      },
      {
        name: "an undo of a stage", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await editAsync(false);
          return await undoAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
        },
        changes: index
      },
      ...[ResetMode.Mixed, ResetMode.Keep].map((mode): ILastMoment => ({
        name: mode === ResetMode.Keep ? "an undo of a reset that kept the changes" : "an undo of a reset", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => await undoAsync(new ResetWriter(runner, mode, await gitAsync("rev-parse", "HEAD^"))),
        changes: index
      })),
      {
        name: "an undo of a switch", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await gitAsync("branch", "topic", "HEAD^");
          return await undoAsync(new BranchSwitchWriter(runner, risks, "topic"));
        },
        changes: { ...index, "the commit of the branch it goes back to": () => moveAsync("refs/heads/main"), "the being there of the branch it goes back to": () => gitAsync("update-ref", "-d", "refs/heads/main") }
      },
      {
        name: "the branches after an undo of a switch", method: GitNames.undoMethod, at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.headMovedBackOnly),
        prepareAsync: async () => await undoAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
        changes: { "that no worktree has the branch": checkOutAsync }
      },
      {
        name: "an undo of a stash", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await repository.writeAsync("new.txt", "new\n");
          await writeFile(path.join(repository.gitFolder, "info", "exclude"), "");
          return await undoAsync(new StashWriter(runner, null, true));
        },
        changes: {
          ...status, "the newest stash": async () => await gitAsync("stash", "store", "-m", "Later",
            await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later")),
          "the room for its new files": async () => {
            await writeFile(path.join(repository.gitFolder, "info", "exclude"), "new.txt\n");
            await repository.writeAsync("new.txt", LATER);
          }
        }
      },
      {
        name: "an undo of a discard", method: GitNames.undoMethod, at: 1, ran: 0, code: FailureCode.Stale, checkpoints: [true],
        prepareAsync: async () => {
          await editAsync(false);
          return await undoAsync(discard("a.txt"));
        },
        changes: { "the files": () => repository.writeAsync("a.txt", LATER) }
      },
      {
        name: "an undo of an applied stash", method: GitNames.undoMethod, at: 1, ran: 0, code: FailureCode.Stale, checkpoints: [true],
        prepareAsync: async () => await undoAsync(await stashEntryAsync(GitNames.stashApplyMethod)),
        changes: { ...index, "the files": () => repository.writeAsync("a.txt", LATER) }
      },
      {
        name: "what is staged in an undo of an applied stash", method: GitNames.undoMethod, at: 2, ran: 0, code: FailureCode.Refused, checkpoints: [true],
        text: Resources.formatStoppedPartway(Resources.formatPutBack(["a.txt"])),
        prepareAsync: async () => await undoAsync(await stashEntryAsync(GitNames.stashApplyMethod)),
        changes: { "the index": stageAsync }
      },
      {
        name: "an undo of a stash's drop", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => await undoAsync(await stashEntryAsync(GitNames.stashDropMethod)),
        changes: head
      },
      {
        name: "an undo of a branch's new name", method: GitNames.undoMethod, at: 1, code: FailureCode.Stale,
        prepareAsync: async () => {
          await gitAsync("branch", "topic");
          return await undoAsync(refWriter(GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], new ChosenRef("refs/heads/topic", null)));
        },
        changes: { ...head, "the branch's commit": () => moveAsync("refs/heads/renamed") }
      },
      {
        name: "the settings after an undo of a new branch", method: GitNames.undoMethod, at: 2, code: FailureCode.Unavailable,
        prepareAsync: async () => {
          const undo = await undoAsync(new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD")));
          await gitAsync("config", "branch.topic.description", "Topic");
          return undo;
        },
        changes: { "the branch's being gone": () => gitAsync("branch", "topic"), "a setting": () => gitAsync("config", "branch.topic.description", "Later") }
      }
    ];

    const CASES = MOMENTS.flatMap(t => (t.checkpoints ?? [true]).map(has => [t.name, Object.isUndefined(t.checkpoints) ? "" : has ? ", with the Checkpoints module" : ", without the Checkpoints module", t, has] as const));

    if (part > 0) {
      const isMine = (_: unknown, index: number): boolean => index % LastMoments.tableParts === part - 1;
      test.each(CASES.flatMap(([name, suffix, moment, has]) => Object.entries(moment.changes).map(([value, changeAsync]) => [name, suffix, value, moment, has, changeAsync] as const)).filter(isMine))(
        "stops %s%s: %s", async (_, __, ___, moment, has, changeAsync) => {
          hasCheckpoints = has;
          const write = await moment.prepareAsync();
          let changed: readonly unknown[] = [];
          onStep = async count => {
            if (count === moment.at) {
              await changeAsync();
              changed = await pictureAsync();
            }
          };

          const failure = await runAsync(write);

          assert.ok(failure instanceof GitFailureException, String(failure));
          assert.deepEqual([failure.code, steps, startedWrites(), fake.restores.length, await pictureAsync()], [moment.code, moment.at, moment.ran ?? moment.at - 1,
            moment.name === "what is staged in an undo of an applied stash" ? 1 : 0, changed]);
          if (!Object.isUndefined(moment.text))
            assert.equal(failure.message, moment.text);
        });

      // The writer's own first read mustn't take what is there by then for what the person saw.
      test.each(MOMENTS.flatMap(t => (t.sent ?? []).map(value => [t.name, value, t] as const)).filter(isMine))("stops %s that was chosen before this changed: %s", async (_, value, moment) => {
        const write = await moment.prepareAsync();
        await moment.changes[value]?.();
        const changed = await pictureAsync();

        const failure = await runAsync(write);

        assert.ok(failure instanceof GitFailureException, String(failure));
        assert.deepEqual([failure.code, startedWrites(), await pictureAsync()], [FailureCode.Stale, 0, changed]);
      });

      test.each(CASES.filter(isMine))("goes on with %s%s when nothing changed", async (_, __, moment, has) => {
        hasCheckpoints = has;
        const write = await moment.prepareAsync();

        assert.equal(await runAsync(write), null);
        assert.deepEqual([write.method, steps >= moment.at, asked > 0], [moment.method, true, !Object.isUndefined(moment.checkpoints)]);
      });
      return;
    }

    test("has a case for every command and every value the document says it compares, and for no other", async () => {
      assert.deepEqual(Object.fromEntries(MOMENTS.map(t => [t.name, Object.keys(t.changes).sort()])), await readDocumentAsync());
      // A clone and a new repository are made where there is nothing to compare.
      assert.deepEqual([...new Set(MOMENTS.map(t => t.method))].sort(), Object.keys(Resources.writeWorks).filter(t => t !== GitNames.cloneMethod && t !== GitNames.initMethod).sort());
    });

    test("stages what the files hold as git starts, also in a later part, and when another file is staged meanwhile", async () => {
      await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));
      await repository.writeAsync("c.txt", "edited\n");
      runner.onWrite = async count => {
        if (count === 2) {
          await stageAsync();
          await repository.writeAsync("c.txt", LATER);
        }
      };

      assert.equal(await runAsync(new StageWriter(runner, hooks, filters, ["a.txt", "c.txt"])), null);
      assert.equal(`${await gitAsync("show", ":c.txt")}\n`, LATER);
      assert.equal(await gitAsync("diff", "--cached", "--name-only"), "a.txt\nc.txt\nstaged.txt");
    });

    test("stages a submodule in a later part", async () => {
      await gitAsync("clone", "--quiet", remote, "sub");
      await gitAsync("add", "sub");
      await gitAsync("commit", "--quiet", "-m", "Add sub");
      await gitAsync("-C", "sub", "commit", "--quiet", "--allow-empty", "-m", "Ahead");
      await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));

      assert.equal(await runAsync(new StageWriter(runner, hooks, filters, ["a.txt", "sub"])), null);
      assert.equal(await gitAsync("diff", "--cached", "--name-only"), "a.txt\nsub");
    });

    test.each(["the first part", "a later part"])("stages a deleted file that is there again as git starts %s, as it is then", async part => {
      if (part === "a later part")
        await linkAsync();
      await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));
      onStep = async count => {
        if (count === (part === "a later part" ? 2 : 1))
          await repository.writeAsync("a.txt", LATER);
      };

      assert.equal(await runAsync(new StageWriter(runner, hooks, filters, part === "a later part" ? ["folder/f.txt", "a.txt"] : ["a.txt"])), null);
      assert.equal(`${await gitAsync("show", ":a.txt")}\n`, LATER);
      assert.equal(await gitAsync("diff", "--cached", "--name-status"), part === "a later part" ? "M\ta.txt\nD\tfolder/f.txt" : "M\ta.txt");
    });

    test("stages the file a rename came from when it is there again as git starts", async () => {
      await rename(fileOf("a.txt"), fileOf("b.txt"));
      await gitAsync("add", "--intent-to-add", "b.txt");
      onStep = () => repository.writeAsync("a.txt", LATER);

      assert.equal(await runAsync(new StageWriter(runner, hooks, filters, ["b.txt"])), null);
      assert.equal(`${await gitAsync("show", ":a.txt")}\n`, LATER);
    });

    test.each(["with the commit it was shown at", "without one", "with branch.autoSetupMerge off"])("switches to the remote's branch that was chosen and tracks it, not the one checkout.defaultRemote names: %s", async shown => {
      if (shown === "with branch.autoSetupMerge off")
        await gitAsync("config", "branch.autoSetupMerge", "false");
      await gitAsync("remote", "add", "second", remote);
      await gitAsync("config", "checkout.defaultRemote", "origin");
      await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD^");
      await gitAsync("update-ref", "refs/remotes/second/topic", "HEAD");

      assert.equal(await runAsync(new BranchSwitchWriter(runner, risks, "topic", shown === "without one" ? null : await gitAsync("rev-parse", "HEAD"), "second/topic")), null);
      assert.deepEqual([await gitAsync("rev-parse", "--abbrev-ref", "HEAD@{upstream}"), runner.given], [`second/topic`, [["switch", "--create", "topic", "--track", "refs/remotes/second/topic"]]]);
    });

    // Chosen without a commit, as the list hadn't the branch.
    test.each([["the remote has it", true, true], ["the remote hasn't it", false, true], ["the remote hasn't it", false, false]] as const)(
      "switches to the chosen remote's branch or to none, and never to a local one or another remote's: %s (%s), with a local one: %s", async (_, isThere, isLocal) => {
        await gitAsync("remote", "add", "second", remote);
        await gitAsync("update-ref", "refs/remotes/second/topic", "HEAD");
        if (isThere)
          await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
        if (isLocal)
          await gitAsync("branch", "--no-track", "topic");

        const failure = await runAsync(new BranchSwitchWriter(runner, risks, "topic", null, "origin/topic"));

        assert.ok(isLocal ? failure instanceof StatusMovedException : failure instanceof SwitchNoBranchException && failure.branch === "origin/topic", String(failure));
        assert.deepEqual([startedWrites(), await gitAsync("branch", "--show-current")], [0, "main"]);
      });

    // What a write starts from, and the write; each one's undo puts branches back.
    const UNDONE: Readonly<Record<string, () => Promise<IGitWrite>>> = {
      "a switch": async () => {
        await gitAsync("branch", "topic", "HEAD^");
        return new BranchSwitchWriter(runner, risks, "topic");
      },
      "a switch to a remote's branch": async () => {
        await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD^");
        return new BranchSwitchWriter(runner, risks, "topic", null, "origin/topic");
      },
      "a new branch": () => Promise.resolve(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
      "a new branch at a commit": async () => new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD^")),
      "a branch's new name": async () => {
        await gitAsync("branch", "topic");
        return refWriter(GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], new ChosenRef("refs/heads/topic", null));
      },
      "a branch's deletion": async () => {
        await gitAsync("branch", "topic");
        return refWriter(GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], new ChosenRef("refs/heads/topic", null));
      },
      "a commit": async () => {
        await stageAsync();
        return new CommitWriter(runner, hooks, "Add staged");
      },
      "a reset": async () => new ResetWriter(runner, ResetMode.Mixed, await gitAsync("rev-parse", "HEAD^")),
      "a revert": async () => new PickWriter(runner, hooks, GitNames.revertMethod, await gitAsync("rev-parse", "HEAD")),
      "a rebase that moves a stacked branch": async () => {
        const [onto, first] = [await commitAsync("Topic"), await aheadAsync()];
        await gitAsync("update-ref", "refs/heads/stacked", first);
        await gitAsync("reset", "--quiet", "--hard", first);
        return new RebaseWriter(runner, hooks, onto, [new RebaseStep(first, RebaseAction.Pick, null)], true);
      }
    };
    test.each(Object.keys(UNDONE).flatMap(t => [[t, "nothing else"], [t, "another program's branch"]] as const))("offers the undo of %s only when no branch moved that it doesn't change: %s", async (name, moved) => {
      await gitAsync("branch", "aside");
      const write = await UNDONE[name]?.();
      assert.ok(!Object.isUndefined(write));
      runner.onAnswered = async run => {
        if (run.access === Access.Write && moved === "another program's branch")
          await moveAsync("refs/heads/aside");
      };

      assert.equal(await runAsync(write), null);
      assert.equal(journal.read(folders.commonGitFolder).entries.at(-1)?.undo === UndoMode.None, moved === "another program's branch");
    });

    // The branch the switch left, and the one it went to, as another program moves each right after git's switch.
    test.each([["a switch", "main"], ["a switch", "topic"], ["a switch to a remote's branch", "main"], ["a switch to a remote's branch", "topic"], ["a new branch", "main"], ["a new branch", "topic"]] as const)(
      "offers no undo of %s when %s moved meanwhile", async (name, moved) => {
        const write = await UNDONE[name]?.();
        assert.ok(!Object.isUndefined(write));
        runner.onAnswered = async run => {
          if (run.access === Access.Write)
            await moveAsync(`refs/heads/${moved}`);
        };

        assert.equal(await runAsync(write), null);
        assert.equal(journal.read(folders.commonGitFolder).entries.at(-1)?.undo, UndoMode.None);
      });

    test.each([GitNames.stashApplyMethod, GitNames.stashPopMethod, GitNames.stashDropMethod].flatMap(t => [[t, "was cut", "first"], [t, "was cut", "last"], [t, "failed", "first"], [t, "failed", "last"]] as const))(
      "takes nothing from the stash list for %s, though it names the stash, when it %s at the %s look", async (method, answer, look) => {
        const write = await stashEntryAsync(method);
        const list = await gitAsync(...Resources.stashIdsArguments);
        const before = await pictureAsync();
        let isLast = look === "first";
        onStep = () => {
          isLast = true;
          return Promise.resolve();
        };
        runner.answer = run => isLast && Resources.stashIdsArguments.every(t => run.arguments.includes(t))
          ? new ProgramResult(new ProcessExit(answer === "failed" ? 128 : 0, null), Buffer.from(`${list}\n`), Buffer.alloc(0), answer === "was cut") : null;

        const failure = await runAsync(write);

        assert.ok(failure instanceof GitFailedException, String(failure));
        assert.deepEqual([startedWrites(), await pictureAsync()], [0, before]);
      });

    test.each([GitNames.stashApplyMethod, GitNames.stashDropMethod])("takes no other stash for one that is gone: %s", async method => {
      const write = await stashEntryAsync(method);
      await gitAsync("stash", "store", "-m", "Later", await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later"));
      await gitAsync("stash", "drop", "--quiet", "stash@{1}");
      const before = await pictureAsync();

      const failure = await runAsync(write);

      assert.ok(failure instanceof StashGoneException, String(failure));
      assert.deepEqual([startedWrites(), await pictureAsync()], [0, before]);
    });

    test("counts a popped stash as dropped when another program dropped it once it was applied", async () => {
      const pop = await stashEntryAsync(GitNames.stashPopMethod);
      onStep = async count => {
        if (count === 2)
          await gitAsync("stash", "drop", "--quiet");
      };

      assert.equal(await runAsync(pop), null);
      assert.deepEqual([await readFile(fileOf("a.txt"), "utf8"), startedWrites(), await gitAsync("for-each-ref", "refs/stash")], ["stashed\n", 1, ""]);
    });

    test("keeps a popped stash's changes and says so when git fails to drop it", async () => {
      const pop = await stashEntryAsync(GitNames.stashPopMethod);
      const stash = await gitAsync("rev-parse", "refs/stash");
      runner.answer = run => run.access === Access.Write && run.arguments.includes("drop") ? new ProgramResult(new ProcessExit(1, null), Buffer.alloc(0), Buffer.from("fatal: it failed\n"), false) : null;

      const failure = await runAsync(pop);

      assert.ok(failure instanceof GitFailedException, String(failure));
      assert.deepEqual([await readFile(fileOf("a.txt"), "utf8"), await gitAsync("rev-parse", "refs/stash")], ["stashed\n", stash]);
    });

    test("switches to no branch that moved as git starts, when it was asked for by its name alone", async () => {
      await gitAsync("branch", "topic", "HEAD^");
      const start = await gitAsync("rev-parse", "HEAD");
      onStep = async () => await gitAsync("update-ref", "refs/heads/topic", await commitAsync("Later"));

      const failure = await runAsync(new BranchSwitchWriter(runner, risks, "topic"));

      assert.ok(failure instanceof GitFailureException && failure.code === FailureCode.Stale, String(failure));
      assert.deepEqual([startedWrites(), await gitAsync("rev-parse", "HEAD"), await gitAsync("symbolic-ref", "HEAD")], [0, start, "refs/heads/main"]);
    });

    test("applies a stash that only moved down the list as git starts", async () => {
      const apply = await stashEntryAsync(GitNames.stashApplyMethod);
      onStep = async () => await gitAsync("stash", "store", "-m", "Later", await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later"));

      assert.equal(await runAsync(apply), null);
      assert.equal(await readFile(fileOf("a.txt"), "utf8"), "stashed\n");
    });

    // An answer that doesn't tell whether something is there never passes for its being gone.
    const STASH_PARENTS = ["rev-list", "--parents"];
    const PROBES: readonly (readonly [string, readonly string[], () => Promise<IGitWrite>])[] = [
      ["an applied stash and its parents", STASH_PARENTS, () => stashEntryAsync(GitNames.stashApplyMethod)],
      ["a popped stash and its parents", STASH_PARENTS, () => stashEntryAsync(GitNames.stashPopMethod)],
      ["an undo of a stash and its parents", STASH_PARENTS, async () => {
        await editAsync(false);
        return await undoAsync(new StashWriter(runner, null, false));
      }],
      ["an applied stash and the list", Resources.stashIdsArguments, () => stashEntryAsync(GitNames.stashApplyMethod)],
      ["a stash's drop and the list", Resources.stashIdsArguments, () => stashEntryAsync(GitNames.stashDropMethod)],
      ["an undo of the last commit and its parent", Resources.parentArguments, () => Promise.resolve(new ResetWriter(runner, ResetMode.Soft, null))]
    ];
    test.each(PROBES)("starts nothing when git fails to answer: %s", async (_, probe, prepareAsync) => {
      const write = await prepareAsync();
      const before = await pictureAsync();
      runner.answer = run => probe.every(t => run.arguments.includes(t)) && !run.arguments.includes("HEAD") ? new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: no answer\n"), false) : null;

      const failure = await runAsync(write);

      assert.ok(failure instanceof GitFailedException, String(failure));
      assert.deepEqual([startedWrites(), await pictureAsync()], [0, before]);
    });

    test("reads no side of a file as empty when git fails to say whether there is a commit", async () => {
      runner.answer = run => ["ls-tree", "rev-parse"].some(t => run.arguments.includes(t)) ? new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: no answer\n"), false) : null;

      await assert.rejects(new FileTextsReader(runner, AppDatabases.none).readSidesAsync(folders, "a.txt", true), t => t instanceof GitFailedException);
    });

    test.each(["is cut", "names another number of parents", "names another commit"])("starts nothing for a stash when git's answer on its parents %s", async answer => {
      const apply = await stashEntryAsync(GitNames.stashApplyMethod);
      const id = await gitAsync("rev-parse", "refs/stash");
      const text = answer === "names another commit" ? `${"f".repeat(40)} ${id} ${id}\n` : answer === "is cut" ? `${id} ${id} ${id}\n` : `${id} ${id}\n`;
      runner.answer = run => STASH_PARENTS.every(t => run.arguments.includes(t)) ? new ProgramResult(new ProcessExit(0, null), Buffer.from(text), Buffer.alloc(0), answer === "is cut") : null;

      assert.ok(await runAsync(apply) instanceof GitFailedException);
      assert.equal(startedWrites(), 0);
    });

    test.each(["the branch", "the first commit", "the operation in progress"])("makes no branch in a repository without a commit: %s", async value => {
      const first = await gitAsync("rev-parse", "HEAD");
      const outcomes: unknown[] = [];
      // Held to the status it was chosen on, and to the record of what was seen.
      for (const [name, seenOf] of [["status", () => null], ["record", (t: GitStatus) => GitSeenRepository.of(t)]] as const) {
        const empty = path.join(repository.root, name);
        await gitAsync("init", "--quiet", "--initial-branch=main", empty);
        folders = await reader.readAsync(empty);
        runner.onWrite = async () => {
          if (value === "the branch")
            await gitAsync("-C", empty, "symbolic-ref", "HEAD", "refs/heads/aside");
          else if (value === "the first commit")
            await gitAsync("-C", empty, "commit", "--quiet", "--allow-empty", "-m", "First");
          else
            await writeFile(path.join(folders.gitFolder, "REVERT_HEAD"), `${first}\n`);
        };
        const failure = await runAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null), seenOf);
        outcomes.push([failure instanceof GitFailureException ? failure.code : failure, startedWrites()]);
      }

      assert.deepEqual(outcomes, [[FailureCode.Stale, 0], [FailureCode.Stale, 0]]);
    });

    test("undoes the commit that was shown, though another one is checked out while its parent is read", async () => {
      const start = await gitAsync("rev-parse", "HEAD");
      const shown = await commitAsync("Shown");
      const other = await commitAsync("Other", await commitAsync("Between"));
      await gitAsync("update-ref", "HEAD", shown);
      const isParent = (values: readonly string[]): boolean => values.some(t => t === `${shown}^` || t === "HEAD^");
      runner.onAsked = async run => {
        if (isParent(run.arguments))
          await gitAsync("update-ref", "HEAD", other);
      };
      runner.onAnswered = async run => {
        if (isParent(run.arguments))
          await gitAsync("update-ref", "HEAD", shown);
      };

      assert.equal(await runAsync(new ResetWriter(runner, ResetMode.Soft, null)), null);
      assert.equal(await gitAsync("rev-parse", "HEAD"), start);
    });

    test.each(["another stash", "nothing else"])("offers the undo of a stash only while it is surely that one: %s was stashed meanwhile", async meanwhile => {
      await repository.writeAsync("a.txt", "edited\n");
      runner.onAnswered = async run => {
        if (run.arguments.includes("push") && meanwhile === "another stash")
          await gitAsync("stash", "store", "-m", "Later", await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later"));
      };

      assert.equal(await runAsync(new StashWriter(runner, null, false)), null);
      assert.equal(journal.read(folders.commonGitFolder).entries.at(-1)?.undo, meanwhile === "another stash" ? UndoMode.None : UndoMode.Stash);
    });

    test.each([["applied stash", "a file"], ["applied stash", "the index"], ["discard", "a file"]] as const)("puts no files back for an undo of a %s once %s changed while the checkpoint is read", async (kind, value) => {
      let write: IGitWrite;
      if (kind === "discard") {
        await repository.writeAsync("a.txt", "edited\n");
        write = new DiscardWriter(runner, ["a.txt"], checkpoints, new StepLog(() => 0, () => undefined));
      } else
        write = new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashApplyMethod, await stashAsync());
      const undo = await undoAsync(write);
      fake.onPreview = () => value === "a file" ? repository.writeAsync("a.txt", LATER) : stageAsync();

      const failure = await runAsync(undo);

      assert.ok(value === "a file" ? failure instanceof UndoPathsChangedException : failure instanceof UndoMovedException);
      assert.deepEqual([fake.previews.length, fake.restores.length, runner.given.length], [1, 0, 0]);
    });

    const COMMANDS = ["merge", "cherry-pick", "revert", "rebase"] as const;
    const isOperation = (run: ProgramRun, command: string): boolean => run.access === Access.Write && run.arguments.includes(command);
    // The command, and what git keeps of the operation the command begins: each file with its text.
    const operationOfAsync = async (command: (typeof COMMANDS)[number]): Promise<readonly [IGitWrite, Readonly<Record<string, string>>]> => {
      const [topic, first] = [await commitAsync("Topic"), await gitAsync("rev-parse", "HEAD")];
      if (command === "merge")
        return [new PickWriter(runner, hooks, GitNames.mergeMethod, topic), { "MERGE_HEAD": topic }];
      if (command === "cherry-pick")
        return [new PickWriter(runner, hooks, GitNames.cherryPickMethod, topic), { "CHERRY_PICK_HEAD": topic }];
      if (command === "revert")
        return [new PickWriter(runner, hooks, GitNames.revertMethod, first), { "REVERT_HEAD": first }];
      const start = await commitAsync("Ahead");
      await gitAsync("update-ref", "HEAD", start);
      return [new RebaseWriter(runner, hooks, topic, [new RebaseStep(start, RebaseAction.Pick, null)], false),
        { "rebase-merge/head-name": await gitAsync("symbolic-ref", "HEAD"), "rebase-merge/orig-head": start, "rebase-merge/onto": topic }];
    };
    const keepAsync = async (files: Readonly<Record<string, string>>): Promise<void> => {
      for (const [file, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(repository.gitFolder, file)), { recursive: true });
        await writeFile(path.join(repository.gitFolder, file), `${text}\n`);
      }
    };
    const areLeftAsync = async (files: Readonly<Record<string, string>>): Promise<boolean> =>
      (await Promise.all(Object.keys(files).map(t => FilePresence.existsAsync(path.join(repository.gitFolder, t))))).every(t => t);

    // Nothing proves whose operation is there once a command failed: another program may have begun the same one in that moment, too.
    test.each(COMMANDS.flatMap(t => [[t, "of the same commits"], [t, "of another kind"], [t, "that can't be read"]] as const))("leaves the operation in progress alone after a failed %s, and names it: one %s", async (command, left) => {
      const [write, own] = await operationOfAsync(command);
      const files = left === "of the same commits" ? own : command === "rebase" ? { "MERGE_HEAD": await gitAsync("rev-parse", "HEAD") } : { "rebase-merge/head-name": "refs/heads/another" };
      const unreadable = path.join(repository.gitFolder, "rebase-merge", "head-name");
      runner.onAnswered = async run => {
        if (!isOperation(run, command))
          return;
        if (left === "that can't be read")
          await mkdir(unreadable, { recursive: true });
        else
          await keepAsync(files);
      };
      runner.answer = run => isOperation(run, command) ? new ProgramResult(new ProcessExit(1, null), Buffer.alloc(0), Buffer.from("error: it failed\n"), false) : null;
      const other = command === "rebase" ? "merge" : "rebase";
      const text = left === "that can't be read" ? `The ${command} failed. Couldn't check the repository's state. Refresh before you go on.`
        : `The ${command} failed, and a ${left === "of the same commits" ? command : other} is in progress. Continue or abort it yourself.`;

      const failure = await runAsync(write);

      assert.ok(failure instanceof OperationLeftException);
      assert.equal(failure.message, text);
      assert.deepEqual([runner.given.length, left === "that can't be read" ? await FilePresence.existsAsync(unreadable) : await areLeftAsync(files)], [1, true]);
    });

    test.each([GitNames.continueOperationMethod, GitNames.abortOperationMethod])("leaves a real merge that a hook stopped, for the person's %s", async method => {
      const topic = await commitAsync("Topic");
      await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
      const start = await gitAsync("rev-parse", "HEAD");
      const hook = path.join(repository.gitFolder, "hooks", "pre-merge-commit");
      await mkdir(path.dirname(hook), { recursive: true });
      await writeFile(hook, "#!/bin/sh\nexit 1\n");
      await chmod(hook, 0o755);

      const failure = await runAsync(new PickWriter(runner, hooks, GitNames.mergeMethod, topic));
      await unlink(hook);

      assert.ok(failure instanceof OperationLeftException, String(failure));
      assert.equal(failure.message, "The merge failed, and a merge is in progress. Continue or abort it yourself.");
      assert.deepEqual([startedWrites(), await gitAsync("rev-parse", "HEAD"), await areLeftAsync({ "MERGE_HEAD": topic })], [1, start, true]);
      assert.equal(await runAsync(new OperationWriter(runner, hooks, method)), null);
      assert.deepEqual([await gitAsync("rev-parse", method === GitNames.continueOperationMethod ? "HEAD^" : "HEAD"), await areLeftAsync({ "MERGE_HEAD": topic })], [start, false]);
    });

    // Git keeps a cherry-pick in progress when a hook stops its commit, and of a revert only the staged change, so there is nothing to go on with or to abort then.
    test.each(["a cherry-pick, which goes on", "a cherry-pick, which is aborted", "a revert"])("leaves what git kept of %s after a hook stopped it", async what => {
      const isRevert = what === "a revert";
      const start = await gitAsync("rev-parse", "HEAD");
      await repository.writeAsync("topic.txt", "topic\n");
      await gitAsync("add", "topic.txt");
      await gitAsync("commit", "--quiet", "-m", "Topic");
      const topic = await gitAsync("rev-parse", "HEAD");
      if (!isRevert)
        await gitAsync("reset", "--quiet", "--hard", start);
      const before = await gitAsync("rev-parse", "HEAD");
      const hook = path.join(repository.gitFolder, "hooks", "prepare-commit-msg");
      await mkdir(path.dirname(hook), { recursive: true });
      await writeFile(hook, "#!/bin/sh\nexit 1\n");
      await chmod(hook, 0o755);

      const failure = await runAsync(new PickWriter(runner, hooks, isRevert ? GitNames.revertMethod : GitNames.cherryPickMethod, topic));
      const left = await statuses.readAsync(folders);
      await unlink(hook);

      assert.ok(failure instanceof (isRevert ? GitFailedException : OperationLeftException), String(failure));
      assert.deepEqual([left.entries.map(t => t.path), await gitAsync("rev-parse", "HEAD"), startedWrites()], [["topic.txt"], before, 1]);
      if (isRevert) {
        assert.equal(left.operation, null);
        return;
      }
      assert.equal(failure.message, "The cherry-pick failed, and a cherry-pick is in progress. Continue or abort it yourself.");
      assert.deepEqual([left.operation?.kind, left.operation?.from], [OperationKind.CherryPick, topic]);
      const goesOn = what.endsWith("goes on");
      assert.equal(await runAsync(new OperationWriter(runner, hooks, goesOn ? GitNames.continueOperationMethod : GitNames.abortOperationMethod)), null);
      const after = await statuses.readAsync(folders);
      assert.deepEqual([after.operation, after.entries, await gitAsync("rev-parse", goesOn ? "HEAD^" : "HEAD")], [null, [], before]);
    });

    test("passes on git's failure to put back what was staged after an applied stash's files", async () => {
      const undo = await undoAsync(new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashApplyMethod, await stashAsync()));
      runner.answer = run => run.arguments.includes("read-tree") ? new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: it failed\n"), false) : null;

      assert.ok(await runAsync(undo) instanceof GitFailedException);
      assert.equal(fake.restores.length, 1);
    });

    test.each([["fails", 1, false], ["is cut", 0, true]] as const)("changes no branch or tag when git's answer on what it names %s", async (_, code, isCut) => {
      await gitAsync("branch", "topic");
      await gitAsync("tag", "topic");
      const before = await pictureAsync();
      const target = (ref: string): ChosenRef => new ChosenRef(ref, null);
      runner.answer = run => run.arguments.includes("for-each-ref") && run.arguments.some(t => t.endsWith("/topic"))
        ? new ProgramResult(new ProcessExit(code, null), Buffer.alloc(0), Buffer.from("no answer\n"), isCut) : null;
      const failures: unknown[] = [];

      for (const write of [
        new BranchSwitchWriter(runner, risks, "topic"),
        new RefWriter(runner, GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], Resources.branchCommand, null, target("refs/heads/topic")),
        new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], Resources.branchCommand, null, target("refs/heads/topic")),
        new RefWriter(runner, GitNames.deleteTagMethod, [...Resources.deleteTagArguments, "refs/tags/topic"], Resources.updateRefCommand, null, new ChosenRef("refs/tags/topic", null, true))
      ]) {
        const failure = await runAsync(write);
        failures.push(failure instanceof GitFailureException ? failure.code : failure, startedWrites());
      }

      assert.deepEqual(failures, [FailureCode.Unavailable, 0, FailureCode.Unavailable, 0, FailureCode.Unavailable, 0, FailureCode.Unavailable, 0]);
      assert.deepEqual(await pictureAsync(), before);
    });

    test.each([["fails", 3, false], ["is cut", 0, true]] as const)("starts no fetch of every remote, no push of a new branch and no stash when git's answer on the addresses, the branch's settings or the stashes %s",
      async (_, code, isCut) => {
        await stashAsync();
        await repository.writeAsync("a.txt", "edited\n");
        await gitAsync("switch", "--quiet", "--create", "topic");
        await gitAsync("update-ref", "HEAD", await commitAsync("Topic"));
        const outcomes: unknown[] = [];

        for (const [write, asked] of [
          [new FetchWriter(runner, true), Resources.allAddressesArguments],
          [new PushWriter(runner, hooks, new SessionBranches()), Resources.branchSettingsArguments],
          [new StashWriter(runner, null, false), Resources.stashIdsArguments]
        ] as const) {
          runner.answer = run => asked.every(t => run.arguments.includes(t)) ? new ProgramResult(new ProcessExit(code, null), Buffer.alloc(0), Buffer.from("no answer\n"), isCut) : null;
          const failure = await runAsync(write);
          outcomes.push([failure instanceof GitFailureException ? failure.code : failure, startedWrites()]);
        }

        assert.deepEqual(outcomes, [[FailureCode.Unavailable, 0], [FailureCode.Unavailable, 0], [FailureCode.Unavailable, 0]]);
      });

    test("deletes no branch that moved since it was shown", async () => {
      await gitAsync("branch", "topic");
      const shown = new ChosenRef("refs/heads/topic", await commitAsync("Shown"));

      const failure = await runAsync(new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], Resources.branchCommand, null, shown));

      assert.deepEqual([failure instanceof GitFailureException ? failure.code : failure, runner.given], [FailureCode.Stale, []]);
    });

    test("sets the upstream of a branch it pushed first beside the settings the branch had", async () => {
      await gitAsync("switch", "--quiet", "--create", "topic");
      await gitAsync("update-ref", "HEAD", await commitAsync("Topic"));
      await gitAsync("config", "branch.topic.description", "Topic");
      await gitAsync("config", "branch.topic.remote", "origin");

      assert.equal(await runAsync(new PushWriter(runner, hooks, new SessionBranches())), null);
      assert.deepEqual([await gitAsync("rev-parse", "--abbrev-ref", "topic@{upstream}"), await gitAsync("config", "branch.topic.description")], ["origin/topic", "Topic"]);
    });

    test("fetches from the address it was asked for when the remote's address changes as git starts", async () => {
      await gitAsync("branch", "--quiet", "--set-upstream-to=origin/main");
      const other = path.join(repository.root, "other.git");
      await gitAsync("clone", "--quiet", "--bare", repository.folder, other);
      const ahead = await commitAsync("Elsewhere");
      await gitAsync("push", "--quiet", other, `${ahead}:refs/heads/main`);
      const before = await gitAsync("rev-parse", "origin/main");
      const isBound = await repository.hasGitAsync(new GitVersion(2, 46));
      runner = new SteppedRunner({ startProcessAsync: async request => {
        if (request.arguments.includes("fetch"))
          await gitAsync("remote", "set-url", "origin", other);
        return await desktop.context.startProcessAsync(request);
      } });

      assert.equal(await runAsync(new FetchWriter(runner)), null);
      assert.equal(await gitAsync("rev-parse", "origin/main"), isBound ? before : ahead);
    });
  }
}
