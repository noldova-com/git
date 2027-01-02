/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, readdir, readFile, rename } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import {
  ConflictResolution, DiffScope, DiffScopeKind, FailureCode, GitChangeParams, GitNames, GitSeenRepository, type GitStatus, RebaseAction, RebaseStep, ResetMode, UndoMode
} from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { WriteComparison } from "../../src/enums/write-comparison.ts";
import { DiscardChangedException } from "../../src/exceptions/discard-changed.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { RepositoryMovedException } from "../../src/exceptions/repository-moved.exception.ts";
import { UpstreamNotSetException } from "../../src/exceptions/upstream-not-set.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { GitVersion } from "../../src/models/git-version.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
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
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { LinesWriter } from "../../src/services/lines.writer.ts";
import { OperationWriter } from "../../src/services/operation.writer.ts";
import { PickWriter } from "../../src/services/pick.writer.ts";
import { PullWriter } from "../../src/services/pull.writer.ts";
import { PushDestinationReader } from "../../src/services/push-destination.reader.ts";
import { PushWriter } from "../../src/services/push.writer.ts";
import { RebaseWriter } from "../../src/services/rebase.writer.ts";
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
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";
import { OptionalFile } from "../fixtures/optional-file.fixture.ts";
import { PreparingSnapshots } from "../fixtures/preparing-snapshots.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { SavedRepository } from "../fixtures/saved-repository.fixture.ts";
import { SettingsAnswers } from "../fixtures/settings-answers.fixture.ts";
import { SteppedRunner } from "../fixtures/stepped-runner.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

type Step = () => Promise<unknown>;

// What a person can have on the screen when they choose an action, each with a change of it by another program and its way back.
const CHANGES = ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite", "branch to switch to", "file", "index"] as const;
const ACTIONS: Readonly<Record<string, readonly (typeof CHANGES)[number][]>> = {
  "merge": ["commit", "branch", "repository"],
  "new branch": ["commit", "branch", "repository"],
  "switch": ["commit", "branch", "repository", "branch to switch to", "file"],
  "pull": ["commit", "branch", "repository", "upstream", "fetch address"],
  "push": ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite"],
  "push from its button": ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite"],
  "force push": ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite", "file"]
};
const MOMENTS = ["between the look and the click", "while it waits for another write", "while it is prepared"] as const;
// The other writes that run git. A discard compares each of its paths itself, so only its repository is the whole write's.
const WRITES = ["stage", "unstage", "stage a change", "stage lines", "commit", "reset", "branch at a commit", "delete a branch", "stash", "drop a stash", "rebase",
  "abort a merge", "resolve a conflict", "fetch", "undo"] as const;
const DISCARDS = ["discard a new file", "discard a change"] as const;

describe("A write held to what the person saw", () => {
  let saved: SavedRepository;
  let settings: SettingsAnswers;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let desktop: DesktopFixture;
  let runner: SteppedRunner;
  let journal: Journal;
  let statuses: StatusReader;
  let reader: RepositoryReader;
  let snapshots: PreparingSnapshots;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  let remote: string;
  let other: string;
  let started: string[][];
  let onGit: ((command: string) => Promise<unknown>) | null;
  const cleanUps: CleanUps = new CleanUps();
  const lastCleanUps: CleanUps = new CleanUps();

  const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();
  const commitAsync = async (message: string, parent: string = "HEAD"): Promise<string> => await gitAsync("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message);
  // What HEAD and every branch and tag of the three repositories name, read without git.
  const stateAsync = async (): Promise<readonly string[]> => (await Promise.all([folders.gitFolder, remote, other].map(async folder => {
    const refs = (await readdir(path.join(folder, "refs"), { recursive: true, withFileTypes: true })).filter(t => t.isFile()).map(t => path.join(t.parentPath, t.name)).sort();
    const packed = await OptionalFile.readAsync(path.join(folder, "packed-refs"), "utf8") ?? "none";
    return [packed, ...await Promise.all([path.join(folder, "HEAD"), ...refs].map(async t => `${path.relative(folder, t)} ${await readFile(t, "utf8")}`))];
  }))).flat();

  beforeAll(async () => {
    repository = await RepositoryFixture.createAsync();
    lastCleanUps.add(() => repository.disposeAsync());
    storage = await DesktopStorage.createAsync();
    lastCleanUps.add(() => storage.disposeAsync());
    [remote, other] = [path.join(repository.root, "remote.git"), path.join(repository.root, "other.git")];
    await gitAsync("clone", "--quiet", "--bare", repository.folder, remote);
    await gitAsync("clone", "--quiet", "--bare", repository.folder, other);
    await gitAsync("remote", "add", "origin", remote);
    await gitAsync("fetch", "--quiet", "origin");
    await gitAsync("branch", "--quiet", "--set-upstream-to=origin/main");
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
    onGit = null;
    started = [];
    runner = new SteppedRunner({ startProcessAsync: async request => {
      const command = request.arguments.find(t => ["push", "pull"].includes(t));
      if (!Object.isUndefined(command))
        await onGit?.(command);
      started.push([...request.arguments]);
      return await desktop.context.startProcessAsync(request);
    } });
    runner.knownSettings = settings;
    statuses = new StatusReader(runner, AppDatabases.none);
    snapshots = new PreparingSnapshots(runner, desktop.context);
    reader = new RepositoryReader(runner, new GitVersionReader(runner));
    folders = await reader.readAsync(repository.folder);
    journal = new Journal();
    writes = new WriteRunner(statuses, snapshots, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  // Each change ends with what puts it back.
  const changeAsync = async (change: (typeof CHANGES)[number]): Promise<Step> => {
    switch (change) {
      case "commit": {
        const head = await gitAsync("rev-parse", "HEAD");
        await gitAsync("update-ref", "HEAD", await commitAsync("Later"));
        return () => gitAsync("update-ref", "HEAD", head);
      }
      case "branch":
        await gitAsync("switch", "--quiet", "--create", "aside");
        return () => gitAsync("switch", "--quiet", "main").then(() => gitAsync("branch", "--quiet", "-D", "aside"));
      case "repository": {
        const [away, copy] = [path.join(repository.root, "away"), path.join(repository.root, "copy")];
        await cp(folders.gitFolder, copy, { recursive: true });
        await rename(folders.gitFolder, away);
        await rename(copy, folders.gitFolder);
        return () => rename(folders.gitFolder, `${copy}-${Date.now()}`).then(() => rename(away, folders.gitFolder));
      }
      case "upstream": {
        const before = await gitAsync("rev-parse", "origin/main");
        await gitAsync("update-ref", "refs/remotes/origin/main", await commitAsync("Fetched", "origin/main"));
        return () => gitAsync("update-ref", "refs/remotes/origin/main", before);
      }
      case "fetch address":
        await gitAsync("remote", "set-url", "origin", other);
        return () => gitAsync("remote", "set-url", "origin", remote);
      case "push address":
        await gitAsync("remote", "set-url", "--push", "origin", other);
        return () => gitAsync("config", "--unset", "remote.origin.pushurl");
      case "push rewrite":
        await gitAsync("config", `url.${other}.pushInsteadOf`, remote);
        return () => gitAsync("config", "--unset", `url.${other}.pushInsteadOf`);
      case "branch to switch to": {
        const before = await gitAsync("rev-parse", "next");
        await gitAsync("update-ref", "refs/heads/next", await commitAsync("Later", "next"));
        return () => gitAsync("update-ref", "refs/heads/next", before);
      }
      case "file":
        await repository.writeAsync("new.txt", "new\n");
        return () => gitAsync("clean", "--quiet", "--force", "new.txt");
      case "index":
        await repository.writeAsync("staged.txt", "staged\n");
        await gitAsync("add", "staged.txt");
        return () => gitAsync("rm", "--quiet", "--force", "staged.txt");
    }
  };

  // What each action needs, and the action as the window sends it for a status.
  const prepareAsync = async (action: string): Promise<(status: GitStatus) => Promise<readonly [IGitWrite, GitSeenRepository | null]>> => {
    const hooks = new HooksReader(runner, AppDatabases.none);
    const risks = new CheckoutRisksReader(hooks, new FilterOptionsReader(runner));
    const markAsync = async (): Promise<string> => (await new PushDestinationReader(runner).readAsync(repository.folder, "origin")).id;
    const branches = new SessionBranches();
    switch (action) {
      case "merge": {
        const merged = await commitAsync("Topic");
        return async t => [new PickWriter(runner, hooks, GitNames.mergeMethod, merged), GitSeenRepository.of(t)];
      }
      case "new branch":
        return async t => [new BranchCreateWriter(runner, hooks, "topic", branches, null), GitSeenRepository.of(t)];
      case "switch": {
        const next = await commitAsync("Next");
        await gitAsync("branch", "next", next);
        return async () => [new BranchSwitchWriter(runner, risks, "next", next), null];
      }
      case "pull": {
        const ahead = await commitAsync("Elsewhere");
        await gitAsync("push", "--quiet", "origin", `${ahead}:refs/heads/main`);
        return async t => [new PullWriter(runner, risks), GitSeenRepository.withRemoteOf(t)];
      }
      case "push":
        await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
        return async t => [new PushWriter(runner, hooks, branches, null, await markAsync()), GitSeenRepository.withRemoteOf(t)];
      case "push from its button":
        await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
        return async t => [new PushWriter(runner, hooks, branches), GitSeenRepository.withRemoteOf(t)];
      default: {
        await gitAsync("push", "--quiet", "origin", `${await commitAsync("Elsewhere")}:refs/heads/main`);
        await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
        return async t => [new PushWriter(runner, hooks, branches, t.upstream?.id ?? null, await markAsync()), null];
      }
    }
  };

  const doneAsync = async (action: string): Promise<string> => {
    switch (action) {
      case "merge":
      case "pull":
        return await gitAsync("log", "-1", "--format=%s", "main");
      case "new branch":
      case "switch":
        return await gitAsync("symbolic-ref", "--short", "HEAD");
      default:
        return await gitAsync("-C", remote, "log", "-1", "--format=%s", "main");
    }
  };
  const DONE: Readonly<Record<string, string>> = { "merge": "Topic", "new branch": "topic", "switch": "next", "pull": "Elsewhere", "push": "Ahead", "push from its button": "Ahead", "force push": "Ahead" };

  // Runs the action with the step at the moment, on what was seen before it.
  const runAsync = async (writeOf: (status: GitStatus) => Promise<readonly [IGitWrite, GitSeenRepository | null]>, moment: (typeof MOMENTS)[number], step: Step): Promise<void> => {
    const status = await statuses.readAsync(folders);
    const [write, seen] = await writeOf(status);
    const running: Promise<unknown>[] = [];
    if (moment === "between the look and the click")
      await step();
    else if (moment === "while it is prepared")
      snapshots.onPrepared = step;
    else
      running.push(writes.runAsync(folders, status.fingerprint, {
        method: GitNames.stageMethod, undo: UndoMode.None, refuse: () => undefined, requestAsync: () => Promise.resolve(null), runAsync: async () => {
          await step();
        }
      }, null));
    await Promise.all([...running, writes.runAsync(folders, status.fingerprint, write, null, undefined, undefined, await reader.boundToAsync(folders.top, folders, seen?.repository ?? null), seen)]);
  };

  test.each(Object.keys(ACTIONS).flatMap(t => MOMENTS.map(moment => [t, moment] as const)))(
    "writes nothing for a %s when something it was chosen on changed %s, and writes once nothing did", async (action, moment) => {
      const writeOf = await prepareAsync(action);
      const outcomes: unknown[] = [];
      for (const change of ACTIONS[action] ?? []) {
        let undo: Step = () => Promise.resolve();
        let changed: readonly string[] = [];
        const failure = await runAsync(writeOf, moment, async () => {
          undo = await changeAsync(change);
          changed = await stateAsync();
        }).then(() => null, (error: unknown) => error);
        outcomes.push([change, failure instanceof GitFailureException ? failure.code : failure, (await stateAsync()).join("\n") === changed.join("\n")]);
        await undo();
      }

      assert.deepEqual(outcomes, (ACTIONS[action] ?? []).map(t => [t, FailureCode.Stale, true]));
      await runAsync(writeOf, moment, () => ACTIONS[action]?.includes("file") === true ? Promise.resolve() : repository.writeAsync("new.txt", "a file it doesn't touch\n"));
      assert.equal(await doneAsync(action), DONE[action]);
    });

  test.each(["push", "push from its button", "force push"])("sends a %s to the address it was asked for when the remote's address changes as git starts", async action => {
    const writeOf = await prepareAsync(action);
    const before = await gitAsync("-C", other, "for-each-ref");
    onGit = () => gitAsync("remote", "set-url", "--push", "origin", other);

    await runAsync(writeOf, "while it is prepared", () => Promise.resolve());

    assert.deepEqual([await doneAsync(action), await gitAsync("-C", other, "for-each-ref"), await gitAsync("rev-parse", "origin/main")],
      ["Ahead", before, await gitAsync("rev-parse", "HEAD")]);
  });

  test("pushes to each of several addresses, and pulls from the one it was asked for, also when the settings' files name others as git starts", async () => {
    const isBound = await repository.hasGitAsync(new GitVersion(2, 46));
    const third = path.join(repository.root, "third.git");
    await gitAsync("clone", "--quiet", "--bare", repository.folder, third);
    const headsAsync = (): Promise<readonly string[]> => Promise.all([remote, other, third].map(t => gitAsync("-C", t, "log", "-1", "--format=%s", "main")));
    await gitAsync("remote", "set-url", "--push", "origin", remote);
    await gitAsync("remote", "set-url", "--push", "--add", "origin", other);
    onGit = command => command === "push" && isBound ? gitAsync("config", "--replace-all", "remote.origin.pushurl", third)
      : command === "pull" && isBound ? gitAsync("remote", "set-url", "origin", third) : Promise.resolve();

    await runAsync(await prepareAsync("push"), "while it is prepared", () => Promise.resolve());
    const pushed = await headsAsync();
    await gitAsync("push", "--quiet", remote, `${await commitAsync("Elsewhere")}:refs/heads/main`);
    const risks = new CheckoutRisksReader(new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner));
    await runAsync(async t => [new PullWriter(runner, risks), GitSeenRepository.withRemoteOf(t)], "while it is prepared", () => Promise.resolve());

    assert.deepEqual([pushed, await gitAsync("log", "-1", "--format=%s")], [["Ahead", "Ahead", "Start"], "Elsewhere"]);
  });

  test("leaves the address to git where insteadOf would change it again", async () => {
    await gitAsync("remote", "set-url", "origin", "short:site");
    await gitAsync("config", `url.${remote}.insteadOf`, "short:site");
    await gitAsync("config", `url.${other}.insteadOf`, remote);
    const before = await gitAsync("-C", other, "for-each-ref");
    const head = await commitAsync("Ahead");
    await gitAsync("update-ref", "HEAD", head);
    const hooks = new HooksReader(runner, AppDatabases.none);

    await runAsync(async t => [new PushWriter(runner, hooks, new SessionBranches()), GitSeenRepository.withRemoteOf(t)], "while it is prepared", () => Promise.resolve());

    assert.deepEqual([await gitAsync("-C", remote, "rev-parse", "main"), await gitAsync("-C", other, "for-each-ref")], [head, before]);
  });

  test("pulls a branch that follows another one of the same repository, which has no remote's address", async () => {
    await gitAsync("switch", "--quiet", "--create", "topic");
    await gitAsync("branch", "--quiet", "--set-upstream-to=main");
    await gitAsync("update-ref", "refs/heads/main", await commitAsync("Local"));
    await gitAsync("remote", "remove", "origin");
    const risks = new CheckoutRisksReader(new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner));

    await runAsync(async t => [new PullWriter(runner, risks), GitSeenRepository.withRemoteOf(t)], "while it is prepared", () => Promise.resolve());

    assert.equal(await gitAsync("log", "-1", "--format=%s", "topic"), "Local");
  });

  const edited = "edited\n";
  const checkpoints = new CheckpointStore(() => null);
  const conflictAsync = async (): Promise<void> => {
    const side = async (text: string, message: string): Promise<string> => {
      await repository.writeAsync("a.txt", text);
      await gitAsync("commit", "--quiet", "--all", "--message", message);
      return await gitAsync("rev-parse", "HEAD");
    };
    const start = await gitAsync("rev-parse", "HEAD");
    const theirs = await side("theirs\n", "Theirs");
    await gitAsync("reset", "--quiet", "--hard", start);
    await side("ours\n", "Ours");
    await assert.rejects(gitAsync("merge", "--quiet", theirs));
  };
  const writeOfAsync = async (name: (typeof WRITES)[number] | (typeof DISCARDS)[number]): Promise<IGitWrite> => {
    const hooks = new HooksReader(runner, AppDatabases.none);
    const filters = new FilterOptionsReader(runner);
    const discard = (file: string): IGitWrite => new DiscardWriter(runner, [file], checkpoints, new StepLog(() => 0, () => undefined));
    const head = await gitAsync("rev-parse", "HEAD");
    switch (name) {
      case "stage":
        await repository.writeAsync("a.txt", edited);
        return new StageWriter(runner, hooks, filters, ["a.txt"]);
      case "unstage":
        await repository.writeAsync("a.txt", edited);
        await gitAsync("add", "a.txt");
        return new UnstageWriter(runner, hooks, ["a.txt"]);
      case "stage a change":
        await repository.writeAsync("a.txt", edited);
        return new ChangeWriter(runner, AppDatabases.none, filters, new GitChangeParams(repository.folder, "a.txt", 0, 1, 0, 1, "a\n", edited, "f1"), false);
      case "stage lines": {
        await repository.writeAsync("a.txt", edited);
        const { files } = await new DiffReader(runner).readAsync(repository.folder, new DiffScope(DiffScopeKind.Worktree), ["a.txt"]);
        return new LinesWriter(runner, filters, "a.txt", [0, 1], files.flatMap(t => t.hunks), false);
      }
      case "commit":
        await repository.writeAsync("a.txt", edited);
        await gitAsync("add", "a.txt");
        return new CommitWriter(runner, hooks, "Message");
      case "reset":
        await gitAsync("update-ref", "HEAD", await commitAsync("Ahead"));
        return new ResetWriter(runner, ResetMode.Mixed, head);
      case "branch at a commit":
        return new BranchAtWriter(runner, "topic", head);
      case "delete a branch":
        await gitAsync("branch", "topic");
        return new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, "topic"], Resources.branchCommand, null);
      case "stash":
        await repository.writeAsync("a.txt", edited);
        return new StashWriter(runner, null, false);
      case "drop a stash":
        await repository.writeAsync("a.txt", edited);
        await gitAsync("stash", "push", "--quiet");
        return new StashEntryWriter(runner, AppDatabases.none, checkpoints, GitNames.stashDropMethod, await gitAsync("rev-parse", "refs/stash"));
      case "rebase": {
        const [onto, ahead] = [await commitAsync("Elsewhere"), await commitAsync("Ahead")];
        await gitAsync("update-ref", "HEAD", ahead);
        return new RebaseWriter(runner, hooks, onto, [new RebaseStep(ahead, RebaseAction.Pick, null)], false);
      }
      case "abort a merge":
        await conflictAsync();
        return new OperationWriter(runner, hooks, GitNames.abortOperationMethod);
      case "resolve a conflict":
        await conflictAsync();
        return new ResolveConflictWriter(runner, AppDatabases.none, hooks, filters, "a.txt", ConflictResolution.Theirs, null);
      case "fetch":
        await gitAsync("-C", remote, "update-ref", "refs/heads/main", await gitAsync("-C", remote, "commit-tree", "main^{tree}", "-p", "main", "-m", "Elsewhere"));
        return new FetchWriter(runner);
      case "undo": {
        await writes.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, new BranchAtWriter(runner, "topic", head), null);
        const made = journal.read(folders.commonGitFolder).entries.at(-1);
        return new UndoWriter(runner, AppDatabases.none, snapshots, journal, checkpoints, made?.id ?? "");
      }
      case "discard a new file":
        await repository.writeAsync("new.txt", "new\n");
        return discard("new.txt");
      case "discard a change":
        await repository.writeAsync("a.txt", edited);
        return discard("a.txt");
    }
  };
  // The writes of the last run that git was started for, besides what the program runner puts before their arguments.
  const startedWrites = (): readonly (readonly string[])[] =>
    runner.given.filter(t => started.some(u => u.slice(-t.length).join("\n") === t.join("\n")));
  const runOnAsync = async (write: IGitWrite, seenOf: (status: GitStatus) => GitSeenRepository | null = () => null): Promise<unknown> => {
    const status = await statuses.readAsync(folders);
    runner.restart();
    started = [];
    return await writes.runAsync(folders, status.fingerprint, write, null, undefined, undefined, await reader.boundToAsync(folders.top, folders), seenOf(status))
      .then(() => null, (error: unknown) => error);
  };

  test.each([...WRITES, ...DISCARDS, ...Object.keys(ACTIONS)])("compares last, whatever writes: %s starts nothing when the repository, its commit or what is staged changes once it has read all it reads", async name => {
    const named = [...WRITES, ...DISCARDS].find(t => t === name);
    const isDiscard = DISCARDS.some(t => t === name);
    const action = Object.isUndefined(named) ? await prepareAsync(name) : null;
    const write = Object.isUndefined(named) ? null : await writeOfAsync(named);
    const outcomes: unknown[] = [];
    // What is staged matters neither to an action of a menu, which is held to the record of what was seen, nor to a write on another branch.
    const changes: readonly (typeof CHANGES)[number][] = isDiscard ? ["repository"] : Object.isNull(write) || write.comparison === WriteComparison.Head ? ["repository", "commit"] : ["repository", "commit", "index"];
    for (const change of changes) {
      let undo: Step = () => Promise.resolve();
      const [made, seen] = Object.isNull(action) ? [write, null] : await action(await statuses.readAsync(folders));
      assert.ok(!Object.isNull(made));
      runner.onWrite = async count => {
        if (count === 1)
          undo = await changeAsync(change);
      };
      const failure = await runOnAsync(made, () => seen);
      runner.onWrite = null;
      outcomes.push([change, failure instanceof GitFailureException ? failure.code : failure, runner.given.length, startedWrites()]);
      await undo();
    }

    // The quick comparison tells another repository from a later commit, and the status holds both.
    const isNamed = isDiscard || write?.comparison === WriteComparison.Index || write?.comparison === WriteComparison.Head;
    assert.deepEqual(outcomes, changes.map(t => [t, isNamed && t === "repository" ? FailureCode.Refused : FailureCode.Stale, 1, []]));
  });

  test.each([["tracked", ["a.txt", "c.txt"]], ["new", ["new.txt", "other.txt"]]] as const)("leaves a %s file that changes right before git starts, and discards the other one", async (_, [changed, other]) => {
    await repository.writeAsync("c.txt", "c\n");
    await gitAsync("add", "c.txt");
    await gitAsync("commit", "--quiet", "-m", "Add c");
    for (const file of [changed, other])
      await repository.writeAsync(file, "first\n");
    runner.onWrite = count => count === 1 ? repository.writeAsync(changed, "second, later\n") : Promise.resolve();
    const write = new DiscardWriter(runner, [changed, other], checkpoints, new StepLog(() => 0, () => undefined));

    const failure = await runOnAsync(write);

    assert.ok(failure instanceof DiscardChangedException);
    assert.equal(await readFile(path.join(repository.folder, changed), "utf8"), "second, later\n");
    assert.deepEqual([started.filter(t => t.includes("restore") || t.includes("clean")).length, await gitAsync("status", "--porcelain=v1", "--", other)], [1, ""]);
  });

  test.each(["drop", "pop"])("takes the stash that was chosen with a %s, though another one shifts its place right before git starts", async kind => {
    await repository.writeAsync("a.txt", edited);
    await gitAsync("stash", "push", "--quiet");
    const chosen = await gitAsync("rev-parse", "refs/stash");
    const later = await gitAsync("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", await commitAsync("Index"), "-m", "Later");
    const last = kind === "drop" ? 1 : 2;
    runner.onWrite = async count => {
      if (count === last)
        await gitAsync("stash", "store", "--message", "Later", later);
    };

    const failure = await runOnAsync(new StashEntryWriter(runner, AppDatabases.none, checkpoints, kind === "drop" ? GitNames.stashDropMethod : GitNames.stashPopMethod, chosen));

    assert.equal(failure, null);
    assert.equal(await gitAsync("log", "--walk-reflogs", "--format=%H", "refs/stash", "--"), later);
  });

  test("starts no second command of a discard once another repository is in the folder, and says that it stopped partway", async () => {
    await repository.writeAsync("a.txt", edited);
    await repository.writeAsync("new.txt", "new\n");
    runner.onWrite = count => count === 2 ? changeAsync("repository") : Promise.resolve();

    const failure = await runOnAsync(new DiscardWriter(runner, ["a.txt", "new.txt"], checkpoints, new StepLog(() => 0, () => undefined)));

    assert.ok(failure instanceof RepositoryMovedException);
    assert.equal(failure.message, `Another repository is in ${folders.top} now, so this stopped partway. Look at what changed before you try again.`);
    assert.deepEqual([startedWrites(), runner.given.length, await readFile(path.join(repository.folder, "a.txt"), "utf8")], [[runner.given[0]], 2, edited]);
  });

  test.each(["another", "no"])("sets no upstream after a push once %s repository is in the folder, and says that the push went through", async kind => {
    await gitAsync("switch", "--quiet", "--create", "topic");
    const head = await commitAsync("Topic");
    await gitAsync("update-ref", "HEAD", head);
    const away = path.join(repository.root, "gone");
    runner.onWrite = count => count !== 2 ? Promise.resolve() : kind === "no" ? rename(folders.gitFolder, away) : changeAsync("repository");

    const failure = await runOnAsync(new PushWriter(runner, new HooksReader(runner, AppDatabases.none), new SessionBranches()));
    if (kind === "no")
      await rename(away, folders.gitFolder);

    assert.ok(failure instanceof UpstreamNotSetException);
    assert.deepEqual([await gitAsync("-C", remote, "rev-parse", "topic"), await gitAsync("for-each-ref", "--format=%(upstream)", "refs/heads/topic")], [head, ""]);
  });

  test("writes no resolved text once another repository is in the folder as the file's versions are read", async () => {
    await conflictAsync();
    const before = await readFile(path.join(repository.folder, "a.txt"), "utf8");
    const resolve = new ResolveConflictWriter(runner, AppDatabases.none, new HooksReader(runner, AppDatabases.none), new FilterOptionsReader(runner), "a.txt",
      ConflictResolution.Text, "resolved\n");
    snapshots.onPrepared = () => {
      runner.onAnswered = async run => {
        if (run.arguments.includes("ls-files")) {
          runner.onAnswered = null;
          await changeAsync("repository");
        }
      };
      return Promise.resolve();
    };

    const failure = await runOnAsync(resolve);

    assert.deepEqual([failure instanceof GitFailureException ? failure.code : failure, await readFile(path.join(repository.folder, "a.txt"), "utf8")], [FailureCode.Stale, before]);
  });

  test("puts nothing back from a checkpoint once another repository is in the folder as the checkpoint is read", async () => {
    const fake = new FakeCheckpoints();
    const store = new CheckpointStore(() => fake);
    await repository.writeAsync("a.txt", edited);
    assert.equal(await runOnAsync(new DiscardWriter(runner, ["a.txt"], store, new StepLog(() => 0, () => undefined))), null);
    const entry = journal.read(folders.commonGitFolder).entries.at(-1);
    fake.onPreview = async () => {
      await changeAsync("repository");
    };

    const failure = await runOnAsync(new UndoWriter(runner, AppDatabases.none, snapshots, journal, store, entry?.id ?? ""));

    assert.ok(failure instanceof RepositoryMovedException);
    assert.deepEqual([fake.previews.length, fake.restores.length], [1, 0]);
  });

  test("switches to no branch whose commit changes while the status is compared last", async () => {
    const action = await prepareAsync("switch");
    const [write] = await action(await statuses.readAsync(folders));
    runner.onWrite = () => {
      runner.onAnswered = async run => {
        if (run.arguments.includes("status")) {
          runner.onAnswered = null;
          await changeAsync("branch to switch to");
        }
      };
      return Promise.resolve();
    };

    const failure = await runOnAsync(write);

    assert.deepEqual([failure instanceof GitFailureException ? failure.code : failure, await gitAsync("symbolic-ref", "--short", "HEAD")], [FailureCode.Stale, "main"]);
  });

  test.each([["pull", "fetch address"], ["push", "fetch address"], ["push", "push address"]] as const)(
    "starts no %s when the %s was another one only while it was read for the command", async (name, change) => {
      const action = await prepareAsync(name);
      const hooks = new HooksReader(runner, AppDatabases.none);
      const [prepared] = await action(await statuses.readAsync(folders));
      const write = name === "push" ? new PushWriter(runner, hooks, new SessionBranches()) : prepared;
      const before = await stateAsync();
      const last = change === "push address" ? "--push" : "get-url";
      snapshots.onPrepared = () => {
        let undo: Step | null = null;
        runner.onAsked = async run => {
          if (Object.isNull(undo) && run.arguments.some(t => ["get-url", "--get-regexp"].includes(t)))
            undo = await changeAsync(change);
        };
        runner.onAnswered = async run => {
          if (!Object.isNull(undo) && run.arguments.includes("get-url") && run.arguments.includes(last)) {
            runner.onAsked = null;
            runner.onAnswered = null;
            await undo();
          }
        };
        return Promise.resolve();
      };

      const failure = await runOnAsync(write, t => GitSeenRepository.withRemoteOf(t));

      assert.deepEqual([failure instanceof GitFailureException ? failure.code : failure, startedWrites(), await stateAsync()], [FailureCode.Stale, [], before]);
    });

  test.each(["pull", "push", "force push"].flatMap(t => [[t, "fails"], [t, "is cut"]] as const))(
    "starts no %s when git's answer on where the command would go %s", async (name, outcome) => {
      const action = await prepareAsync(name);
      const [write, seen] = await action(await statuses.readAsync(folders));
      const before = await stateAsync();
      runner.answer = run => run.arguments.includes("get-url") && Object.keys(run.variables).length > 0
        ? new ProgramResult(new ProcessExit(outcome === "fails" ? 1 : 0, null), Buffer.alloc(0), Buffer.from("no answer\n"), outcome === "is cut") : null;

      const failure = await runOnAsync(write, () => seen);

      assert.ok(failure instanceof GitFailedException);
      assert.deepEqual(await stateAsync(), before);
    });
});
