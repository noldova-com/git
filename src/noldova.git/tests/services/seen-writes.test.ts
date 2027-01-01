/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, rename } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { FailureCode, GitNames, GitSeenRepository, type GitStatus, UndoMode } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { GitVersion } from "../../src/models/git-version.ts";
import type { RefSnapshot } from "../../src/models/ref-snapshot.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { BranchCreateWriter } from "../../src/services/branch-create.writer.ts";
import { BranchSwitchWriter } from "../../src/services/branch-switch.writer.ts";
import { CheckoutRisksReader } from "../../src/services/checkout-risks.reader.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { PickWriter } from "../../src/services/pick.writer.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { PullWriter } from "../../src/services/pull.writer.ts";
import { PushDestinationReader } from "../../src/services/push-destination.reader.ts";
import { PushWriter } from "../../src/services/push.writer.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SessionBranches } from "../../src/services/session-branches.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

type Step = () => Promise<unknown>;

// Runs a step once its snapshot is read, as something that happens while a write is prepared.
class PreparingSnapshots extends RefSnapshotReader {
  public onPrepared: Step | null = null;

  public override async readAsync(folders: RepositoryFolders, withIndex: boolean, signal?: AbortSignal): Promise<RefSnapshot> {
    const snapshot = await super.readAsync(folders, withIndex, signal);
    const step = this.onPrepared;
    this.onPrepared = null;
    await step?.();
    return snapshot;
  }
}

// What a person can have on the screen when they choose an action, each with a change of it by another program and its way back.
const CHANGES = ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite", "branch to switch to", "file"] as const;
const ACTIONS: Readonly<Record<string, readonly (typeof CHANGES)[number][]>> = {
  "merge": ["commit", "branch", "repository"],
  "new branch": ["commit", "branch", "repository"],
  "switch": ["commit", "branch", "repository", "branch to switch to", "file"],
  "pull": ["commit", "branch", "repository", "upstream", "fetch address"],
  "push": ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite"],
  "force push": ["commit", "branch", "repository", "upstream", "fetch address", "push address", "push rewrite", "file"]
};
const MOMENTS = ["between the look and the click", "while it waits for another write", "while it is prepared"] as const;

describe("A write held to what the person saw", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let desktop: DesktopFixture;
  let runner: ProgramRunner;
  let statuses: StatusReader;
  let reader: RepositoryReader;
  let snapshots: PreparingSnapshots;
  let writes: WriteRunner;
  let folders: RepositoryFolders;
  let remote: string;
  let other: string;
  let onGit: ((command: string) => Promise<unknown>) | null;
  const cleanUps: CleanUps = new CleanUps();

  const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();
  const commitAsync = async (message: string, parent: string = "HEAD"): Promise<string> => await gitAsync("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message);
  const stateAsync = async (): Promise<readonly string[]> => await Promise.all([gitAsync("symbolic-ref", "HEAD"), gitAsync("for-each-ref"),
    gitAsync("-C", remote, "for-each-ref"), gitAsync("-C", other, "for-each-ref")]);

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
    [remote, other] = [path.join(repository.root, "remote.git"), path.join(repository.root, "other.git")];
    await gitAsync("clone", "--quiet", "--bare", repository.folder, remote);
    await gitAsync("clone", "--quiet", "--bare", repository.folder, other);
    await gitAsync("remote", "add", "origin", remote);
    await gitAsync("fetch", "--quiet", "origin");
    await gitAsync("branch", "--quiet", "--set-upstream-to=origin/main");
    onGit = null;
    runner = new ProgramRunner({ startProcessAsync: async request => {
      const command = request.arguments.find(t => ["push", "pull"].includes(t));
      if (!Object.isUndefined(command))
        await onGit?.(command);
      return await desktop.context.startProcessAsync(request);
    } });
    statuses = new StatusReader(runner, AppDatabases.none);
    snapshots = new PreparingSnapshots(runner, desktop.context);
    reader = new RepositoryReader(runner, new GitVersionReader(runner));
    folders = await reader.readAsync(repository.folder);
    writes = new WriteRunner(statuses, snapshots, new Journal(), () => undefined, () => undefined, () => false, WriteWorks.unreported());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  // Each change ends with what puts it back.
  const changeAsync = async (change: (typeof CHANGES)[number]): Promise<Step> => {
    const head = await gitAsync("rev-parse", "HEAD");
    switch (change) {
      case "commit":
        await gitAsync("update-ref", "HEAD", await commitAsync("Later"));
        return () => gitAsync("update-ref", "HEAD", head);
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
  const DONE: Readonly<Record<string, string>> = { "merge": "Topic", "new branch": "topic", "switch": "next", "pull": "Elsewhere", "push": "Ahead", "force push": "Ahead" };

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

  test.each(["push", "force push"])("sends a %s to the address it was asked for when the remote's address changes as git starts", async action => {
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
});
