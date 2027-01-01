/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import { ConflictResolution, FailureCode, GitNames, GitSeenRepository, type GitStatus, OperationKind, RebaseAction, RebaseStep, ResetMode, UndoMode } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { Access } from "../../src/enums/access.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { OperationLeftException } from "../../src/exceptions/operation-left.exception.ts";
import { PickEmptyException } from "../../src/exceptions/pick-empty.exception.ts";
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
import { CheckoutRisksReader } from "../../src/services/checkout-risks.reader.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { DiscardWriter } from "../../src/services/discard.writer.ts";
import { FetchWriter } from "../../src/services/fetch.writer.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { PickWriter } from "../../src/services/pick.writer.ts";
import { PushWriter } from "../../src/services/push.writer.ts";
import { RebaseWriter } from "../../src/services/rebase.writer.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RefWriter } from "../../src/services/ref.writer.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { ResetWriter } from "../../src/services/reset.writer.ts";
import { ResolveConflictWriter } from "../../src/services/resolve-conflict.writer.ts";
import { SessionBranches } from "../../src/services/session-branches.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StashEntryWriter } from "../../src/services/stash-entry.writer.ts";
import { StashWriter } from "../../src/services/stash.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UndoWriter } from "../../src/services/undo.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { SteppedRunner } from "../fixtures/stepped-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

// A write with what one of its runs of git relies on: each change is made right before that run, by another program.
interface ILastMoment {
  readonly name: string;
  // Which of the write's runs of git the change comes before, from 1.
  readonly at: number;
  readonly code: FailureCode;
  // What the failure has to say, where it says more than that something moved.
  readonly text?: string;
  readonly prepareAsync: () => Promise<IGitWrite>;
  readonly changes: Readonly<Record<string, () => Promise<unknown>>>;
}

const LATER = "later\n";

describe("A value a write relies on that changes right before git starts", () => {
  let template: RepositoryFixture;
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
  let hooks: HooksReader;
  let filters: FilterOptionsReader;
  let risks: CheckoutRisksReader;
  let remote: string;
  let started: string[][];
  const cleanUps: CleanUps = new CleanUps();

  const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();
  const fileOf = (name: string): string => path.join(repository.folder, name);
  const commitAsync = async (message: string, parent: string = "HEAD"): Promise<string> => await gitAsync("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message);
  const moveAsync = async (ref: string): Promise<unknown> => await gitAsync("update-ref", ref, await commitAsync("Moved", ref));
  const stageAsync = async (): Promise<void> => {
    await repository.writeAsync("staged.txt", "staged\n");
    await gitAsync("add", "staged.txt");
  };

  // Everything of the repository and its files that a write may change, read without writing the index anew.
  const pictureAsync = async (): Promise<readonly unknown[]> => {
    const names = (await readdir(repository.folder, { withFileTypes: true })).filter(t => t.isFile()).map(t => t.name).sort();
    return [
      await readFile(path.join(repository.gitFolder, "HEAD"), "utf8"), await gitAsync("for-each-ref"), await gitAsync("log", "--walk-reflogs", "--format=%H", "--all"),
      await gitAsync("ls-files", "--stage"), await gitAsync("config", "--local", "--list"), await Promise.all(names.map(async t => [t, await readFile(fileOf(t), "utf8")]))
    ];
  };

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    desktop = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => desktop.disposeAsync());
    await repository.writeAsync("c.txt", "c\n");
    await gitAsync("add", "c.txt");
    await gitAsync("commit", "--quiet", "-m", "Add c");
    remote = path.join(repository.root, "remote.git");
    await gitAsync("clone", "--quiet", "--bare", repository.folder, remote);
    await gitAsync("remote", "add", "origin", remote);
    await gitAsync("fetch", "--quiet", "origin");
    started = [];
    runner = new SteppedRunner({ startProcessAsync: async request => {
      started.push([...request.arguments]);
      return await desktop.context.startProcessAsync(request);
    } });
    statuses = new StatusReader(runner, AppDatabases.none);
    reader = new RepositoryReader(runner, new GitVersionReader(runner));
    folders = await reader.readAsync(repository.folder);
    journal = new Journal();
    writes = new WriteRunner(statuses, new RefSnapshotReader(runner, desktop.context), journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    fake = new FakeCheckpoints();
    checkpoints = new CheckpointStore(() => fake);
    hooks = new HooksReader(runner, AppDatabases.none);
    filters = new FilterOptionsReader(runner);
    risks = new CheckoutRisksReader(hooks, filters);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const startedWrites = (): number => runner.given.filter(t => started.some(u => u.slice(-t.length).join("\n") === t.join("\n"))).length;
  const runAsync = async (write: IGitWrite, seenOf: (status: GitStatus) => GitSeenRepository | null = () => null): Promise<unknown> => {
    const status = await statuses.readAsync(folders);
    runner.restart();
    started = [];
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
  const checkOutAsync = async (): Promise<unknown> => await gitAsync("worktree", "add", "--quiet", path.join(repository.root, "linked"), "topic");

  const head = { "the commit": () => moveAsync("HEAD"), "the branch at the same commit": branchAsync, "the operation in progress": operationAsync };
  const MOMENTS: readonly ILastMoment[] = [
    {
      name: "a stage", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await repository.writeAsync("a.txt", "edited\n");
        await repository.writeAsync("c.txt", "edited\n");
        return new StageWriter(runner, hooks, filters, ["a.txt", "c.txt"]);
      },
      changes: { ...head, "the index": stageAsync }
    },
    {
      name: "the second part of a stage", at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway("1 of 2 files were staged."),
      prepareAsync: async () => {
        await rename(fileOf("a.txt"), path.join(repository.root, "a.txt"));
        await repository.writeAsync("c.txt", "edited\n");
        return new StageWriter(runner, hooks, filters, ["a.txt", "c.txt"]);
      },
      changes: { ...head, "what is staged for its file": () => stageTextAsync("c.txt") }
    },
    {
      name: "a new branch", at: 1, code: FailureCode.Stale,
      prepareAsync: () => Promise.resolve(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
      changes: { ...head, "a file": () => repository.writeAsync("a.txt", LATER), "the index": stageAsync }
    },
    {
      name: "the rebase after the messages it prepares", at: 2, code: FailureCode.Stale,
      prepareAsync: async () => {
        const onto = await commitAsync("Elsewhere");
        const first = await commitAsync("First");
        const second = await commitAsync("Second", first);
        await gitAsync("update-ref", "HEAD", second);
        await gitAsync("branch", "stacked", first);
        return new RebaseWriter(runner, hooks, onto, [new RebaseStep(first, RebaseAction.Reword, "Reworded"), new RebaseStep(second, RebaseAction.Pick, null)], true);
      },
      changes: {
        ...head, "the index": stageAsync, "a stacked branch": () => gitAsync("update-ref", "refs/heads/stacked", "HEAD"), "a stacked branch's being there": () => gitAsync("branch", "another", "HEAD^")
      }
    },
    {
      name: "a resolution with one side", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await conflictAsync();
        return resolve(ConflictResolution.Theirs);
      },
      changes: { ...head, "the file": () => repository.writeAsync("a.txt", LATER), "its versions": versionAsync }
    },
    {
      name: "a resolution by deleting", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await conflictAsync(true);
        return resolve(ConflictResolution.Delete);
      },
      changes: { "the file": () => repository.writeAsync("a.txt", LATER), "its versions": versionAsync }
    },
    {
      name: "the mark after a resolution with one side", at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.resolvedNotStaged),
      prepareAsync: async () => {
        await conflictAsync();
        return resolve(ConflictResolution.Ours);
      },
      changes: { ...head, "the file": () => repository.writeAsync("a.txt", LATER), "its versions": versionAsync }
    },
    {
      name: "the mark after a resolution with a text", at: 1, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.resolvedNotStaged),
      prepareAsync: async () => {
        await conflictAsync();
        return resolve(ConflictResolution.Text);
      },
      changes: { ...head, "the file": () => repository.writeAsync("a.txt", LATER), "the file's being there": () => rename(fileOf("a.txt"), path.join(repository.root, "a.txt")), "its versions": versionAsync }
    },
    {
      name: "a stash", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await repository.writeAsync("a.txt", "edited\n");
        return new StashWriter(runner, null, false);
      },
      changes: { ...head, "a file": () => repository.writeAsync("c.txt", LATER), "the index": stageAsync }
    },
    {
      name: "an applied stash", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashApplyMethod, await stashAsync()),
      changes: { ...head, "a file it changes": () => repository.writeAsync("a.txt", LATER), "the index": stageAsync }
    },
    {
      name: "a switch", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("branch", "topic");
        return new BranchSwitchWriter(runner, risks, "topic");
      },
      changes: { ...head, "the branch's commit": () => moveAsync("refs/heads/topic"), "a file": () => repository.writeAsync("a.txt", LATER) }
    },
    {
      name: "a switch to a local branch the remote has too", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("branch", "topic");
        await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
        return new BranchSwitchWriter(runner, risks, "topic", await gitAsync("rev-parse", "HEAD"));
      },
      changes: { "the local branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic") }
    },
    {
      name: "a switch to a remote's branch", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
        return new BranchSwitchWriter(runner, risks, "topic", null, true);
      },
      changes: { "the remote branch's commit": () => moveAsync("refs/remotes/origin/topic"), "the local branch's absence": () => gitAsync("branch", "topic") }
    },
    {
      name: "a switch to the only remote's branch of the name", at: 1, code: FailureCode.Refused,
      prepareAsync: async () => {
        await gitAsync("remote", "add", "second", remote);
        await gitAsync("update-ref", "refs/remotes/origin/topic", "HEAD");
        return new BranchSwitchWriter(runner, risks, "topic", null, true);
      },
      changes: {
        "the other remote's lack of one": () => gitAsync("update-ref", "refs/remotes/second/topic", "HEAD"), "the remote branch's being there": () => gitAsync("update-ref", "-d", "refs/remotes/origin/topic")
      }
    },
    {
      name: "a branch's new name", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("branch", "topic");
        return new RefWriter(runner, GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], Resources.branchCommand, null,
          new ChosenRef("refs/heads/topic", await gitAsync("rev-parse", "topic")));
      },
      changes: { ...head, "its commit": () => moveAsync("refs/heads/topic"), "its being there": () => gitAsync("update-ref", "-d", "refs/heads/topic") }
    },
    {
      name: "a branch's deletion", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("branch", "topic");
        return new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], Resources.branchCommand, null, new ChosenRef("refs/heads/topic", null));
      },
      changes: { ...head, "its commit": () => gitAsync("update-ref", "refs/heads/topic", "HEAD^") }
    },
    {
      name: "a tag's deletion", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("tag", "--annotate", "--message", "First", "v1");
        return new RefWriter(runner, GitNames.deleteTagMethod, [...Resources.deleteTagArguments, "refs/tags/v1"], Resources.updateRefCommand, null,
          new ChosenRef("refs/tags/v1", await gitAsync("rev-parse", "HEAD"), true));
      },
      changes: { ...head, "its object at the same commit": () => gitAsync("tag", "--annotate", "--force", "--message", "Second", "v1", "HEAD") }
    },
    {
      name: "a fetch of every remote", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("remote", "add", "second", remote);
        return new FetchWriter(runner, true);
      },
      changes: { ...head, "the address of another remote than the branch's": () => gitAsync("remote", "set-url", "second", path.join(repository.root, "other.git")) }
    },
    ...[2, 3].map((at): ILastMoment => ({
      name: `the upstream's setting ${at - 1} after a push`, at, code: FailureCode.Unavailable, text: Resources.upstreamNotSet,
      prepareAsync: async () => {
        await gitAsync("switch", "--quiet", "--create", "topic");
        await gitAsync("update-ref", "HEAD", await commitAsync("Topic"));
        return new PushWriter(runner, hooks, new SessionBranches());
      },
      changes: {
        "the branch's being there": () => gitAsync("update-ref", "-d", "refs/heads/topic"), "its remote": () => gitAsync("config", "branch.topic.remote", "second"),
        "its branch there": () => gitAsync("config", "branch.topic.merge", "refs/heads/another")
      }
    })),
    {
      name: "an undo of a new branch", at: 1, code: FailureCode.Refused,
      prepareAsync: async () => await undoAsync(new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD"))),
      changes: { "the worktree that has the branch": checkOutAsync }
    },
    {
      name: "an undo of a stage", at: 1, code: FailureCode.Stale, text: Resources.undoIndexMoved,
      prepareAsync: async () => {
        await repository.writeAsync("a.txt", "edited\n");
        return await undoAsync(new StageWriter(runner, hooks, filters, ["a.txt"]));
      },
      changes: { "the index": stageAsync }
    },
    ...[ResetMode.Mixed, ResetMode.Keep].map((mode): ILastMoment => ({
      name: `an undo of a reset (${mode})`, at: 1, code: FailureCode.Stale, text: Resources.undoIndexMoved,
      prepareAsync: async () => await undoAsync(new ResetWriter(runner, mode, await gitAsync("rev-parse", "HEAD^"))),
      changes: { "the index": stageAsync }
    })),
    {
      name: "an undo of a switch", at: 1, code: FailureCode.Stale, text: Resources.undoIndexMoved,
      prepareAsync: async () => await undoAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
      changes: { "the index": stageAsync }
    },
    {
      name: "the branches after an undo of a switch", at: 2, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.headMovedBackOnly),
      prepareAsync: async () => await undoAsync(new BranchCreateWriter(runner, hooks, "topic", new SessionBranches(), null)),
      changes: { "the worktree that has the branch": checkOutAsync }
    },
    {
      name: "an undo of a stash", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await repository.writeAsync("a.txt", "edited\n");
        return await undoAsync(new StashWriter(runner, null, false));
      },
      changes: {
        ...head, "a file": () => repository.writeAsync("c.txt", LATER), "the newest stash": async () => await gitAsync("stash", "store", "-m", "Later",
          await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later"))
      }
    },
    {
      name: "what is staged in an undo of an applied stash", at: 1, code: FailureCode.Refused, text: Resources.formatStoppedPartway(Resources.formatPutBack(["a.txt"])),
      prepareAsync: async () => await undoAsync(new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashApplyMethod, await stashAsync())),
      changes: { "the index": stageAsync }
    },
    {
      name: "an undo of a branch's new name", at: 1, code: FailureCode.Stale,
      prepareAsync: async () => {
        await gitAsync("branch", "topic");
        return await undoAsync(new RefWriter(runner, GitNames.renameBranchMethod, [...Resources.renameBranchArguments, "topic", "renamed"], Resources.branchCommand, null));
      },
      changes: { "its commit": () => moveAsync("refs/heads/renamed") }
    },
    {
      name: "the settings after an undo of a new branch", at: 2, code: FailureCode.Unavailable,
      prepareAsync: async () => {
        const undo = await undoAsync(new BranchAtWriter(runner, "topic", await gitAsync("rev-parse", "HEAD")));
        await gitAsync("config", "branch.topic.description", "Topic");
        return undo;
      },
      changes: { "the branch's absence": () => gitAsync("branch", "topic"), "a setting": () => gitAsync("config", "branch.topic.description", "Later") }
    }
  ];

  test.each(MOMENTS.flatMap(t => Object.entries(t.changes).map(([value, changeAsync]) => [t.name, value, t, changeAsync] as const)))(
    "stops %s: %s", async (_, __, moment, changeAsync) => {
      const write = await moment.prepareAsync();
      let changed: readonly unknown[] = [];
      runner.onWrite = async count => {
        if (count === moment.at) {
          await changeAsync();
          changed = await pictureAsync();
        }
      };

      const failure = await runAsync(write);

      assert.ok(failure instanceof GitFailureException);
      assert.deepEqual([failure.code, startedWrites(), runner.given.length, await pictureAsync()], [moment.code, moment.at - 1, moment.at, changed]);
      if (!Object.isUndefined(moment.text))
        assert.equal(failure.message, moment.text);
    });

  test.each(MOMENTS.map(t => [t.name, t] as const))("goes on with %s when nothing changed", async (_, moment) => {
    const write = await moment.prepareAsync();

    assert.equal(await runAsync(write), null);
    assert.ok(startedWrites() >= moment.at);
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

  // A command that fails once another program has an operation of its own in progress, or one that can't be read.
  test.each(["merge", "cherry-pick", "revert", "rebase"].flatMap(t => [[t, "another one"], [t, "one that can't be read"]] as const))(
    "leaves an operation alone that a failed %s can't tell for its own: %s", async (command, left) => {
      const [topic, first] = [await commitAsync("Topic"), await gitAsync("rev-parse", "HEAD")];
      const method = { "merge": GitNames.mergeMethod, "cherry-pick": GitNames.cherryPickMethod, "revert": GitNames.revertMethod }[command];
      if (command === "rebase")
        await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
      const write = Object.isUndefined(method) ? new RebaseWriter(runner, hooks, topic, [new RebaseStep(await gitAsync("rev-parse", "HEAD"), RebaseAction.Pick, null)], false)
        : new PickWriter(runner, hooks, method, method === GitNames.revertMethod ? first : topic);
      const isFailing = (run: ProgramRun): boolean => run.access === Access.Write && run.arguments.includes(command) && !run.arguments.includes("--abort");
      runner.onAnswered = async run => {
        if (!isFailing(run))
          return;
        const folder = path.join(repository.gitFolder, "rebase-merge");
        await mkdir(folder);
        if (left === "another one")
          await writeFile(path.join(folder, "head-name"), "refs/heads/another\n");
        else
          await mkdir(path.join(folder, "head-name"));
      };
      runner.answer = run => isFailing(run)
        ? new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: it failed\n"), false) : null;

      const failure = await runAsync(write);

      assert.ok(failure instanceof OperationLeftException);
      assert.equal(failure.message, Resources.formatOperationLeft(command, left === "another one" ? OperationKind.Rebase : null));
      assert.equal(startedWrites(), 0);
    });

  test.each(["a branch", "no branch"])("ends the rebase it started itself, which a failed one left, with %s checked out", async checkedOut => {
    const onto = await commitAsync("Topic");
    await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
    const start = await gitAsync("rev-parse", "HEAD");
    if (checkedOut === "no branch")
      await gitAsync("switch", "--quiet", "--detach");
    const name = checkedOut === "no branch" ? "detached HEAD" : await gitAsync("symbolic-ref", "HEAD");
    const folder = path.join(repository.gitFolder, "rebase-merge");
    const isFailing = (run: ProgramRun): boolean => run.access === Access.Write && run.arguments.includes("rebase") && !run.arguments.includes("--abort");
    runner.onAnswered = async run => {
      if (!isFailing(run))
        return;
      await mkdir(folder);
      await writeFile(path.join(folder, "head-name"), `${name}\n`);
      await writeFile(path.join(folder, "orig-head"), `${start}\n`);
      await writeFile(path.join(folder, "onto"), `${onto}\n`);
    };
    runner.answer = run => isFailing(run)
      ? new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from("fatal: it failed\n"), false) : null;

    const failure = await runAsync(new RebaseWriter(runner, hooks, onto, [new RebaseStep(start, RebaseAction.Pick, null)], false));

    assert.ok(failure instanceof GitFailedException);
    assert.deepEqual([startedWrites(), await gitAsync("rev-parse", "HEAD"), await readdir(repository.gitFolder).then(t => t.includes("rebase-merge"))], [1, start, false]);
  });

  test("ends the cherry-pick it started itself, which one that changes nothing left, and only while the branch is at the commit it was", async () => {
    const empty = await commitAsync("Empty");
    const pick = (): PickWriter => new PickWriter(runner, hooks, GitNames.cherryPickMethod, empty);

    const ended = await runAsync(pick());
    const isLeft = (await readdir(repository.gitFolder)).includes("CHERRY_PICK_HEAD");
    runner.onAnswered = async run => {
      if (run.access === Access.Write && run.arguments.includes("cherry-pick") && !run.arguments.includes("--abort"))
        await gitAsync("update-ref", "HEAD", empty);
    };
    const failure = await runAsync(pick());

    assert.ok(ended instanceof PickEmptyException && !isLeft);
    assert.ok(failure instanceof OperationLeftException);
    assert.equal(failure.message, Resources.formatOperationLeft("cherry-pick", OperationKind.CherryPick));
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
});
