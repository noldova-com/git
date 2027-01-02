/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { type FSWatcher, readFileSync, watch } from "node:fs";
import { chmod, link, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, onTestFinished, vi } from "vitest";

import { JsonReader } from "@noldova/context.json";
import { FailureCode as DesktopCode, NotificationPost, ShellClients } from "@noldova/desktop.protocol";
import { ClientClosure, MethodFailureException, NotificationHandle, RequestContext } from "@noldova/desktop.runtime";
import type { FakeRuntimePartContext } from "@noldova/desktop.runtime/testing";
import {
  DiffScopeKind, FailureCode, FileState, GitCode, GitCommandLog, GitCommandOutput, GitCommitDetail, GitCommitPath, GitCommitPaths, GitCommitSignature, GitCommitSigning, GitConflict, GitDiff, GitFailure, GitFileTexts, GitGraph, GitJournal, GitJournalEntry, GitLog, GitMarkerCheck, GitMessageReference,
  GitBranchTrack, GitCloneProgress, GitCommitMessage, GitMergedBranches, GitMessageReferences, GitNames, GitPushDestination, GitRemoteTracks, GitRepositories, GitShownFile, GitStageProgress, GitStatus, GitUndoProgress, GitWorktrees, type JsonValue, SignatureState, SigningFormat, UndoMode,
  WorktreeRecord
} from "@noldova/git.protocol";

import { RuntimePart } from "../src/api/index.ts";
import { TreeWatch } from "../src/enums/tree-watch.ts";
import { WatchStart } from "../src/enums/watch-start.ts";
import { ColumnInvalidException } from "../src/exceptions/column-invalid.exception.ts";
import { ProgramTimedOutException } from "../src/exceptions/program-timed-out.exception.ts";
import { GitVersion } from "../src/models/git-version.ts";
import { SystemClock } from "../src/models/system-clock.ts";
import { Resources } from "../src/resources.ts";
import { RepositoryFolders } from "../src/models/repository-folders.ts";
import { ChangeMonitor } from "../src/services/change-monitor.ts";
import { StatusReader } from "../src/services/status.reader.ts";
import { FileCopier } from "../src/services/file-copier.ts";
import { UnfinishedSave } from "../src/services/unfinished-save.ts";
import { WorktreeTable } from "../src/services/worktree-table.ts";
import { CleanUps } from "./fixtures/clean-ups.fixture.ts";
import { DatabaseLock } from "./fixtures/database-lock.fixture.ts";
import { DesktopFixture } from "./fixtures/desktop.fixture.ts";
import { FakeCheckpoints } from "./fixtures/fake-checkpoints.fixture.ts";
import { FileEventsFixture } from "./fixtures/file-events.fixture.ts";
import { MissingProgram } from "./fixtures/missing-program.fixture.ts";
import { RepositoryFixture } from "./fixtures/repository.fixture.ts";

interface IWriteCase {
  readonly name: string;
  readonly payload: (basedOn: string) => JsonValue;
}

class NewWriteCase {
  public readonly name: string;
  public readonly payload: JsonValue;

  public constructor(name: string, payload: JsonValue) {
    this.name = name;
    this.payload = payload;
  }
}

describe("RuntimePart", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let context: FakeRuntimePartContext;
  let part: RuntimePart;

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
    context = supervisor.context;
    context.answer("findService", () => null);
    context.settings.answer("read", () => null);
    part = new RuntimePart();
    await part.activateAsync(context);
    cleanUps.add(() => part.deactivateAsync());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const callAsync = async (name: string, payload: JsonValue): Promise<JsonValue> => {
    const handler = supervisor.methods.get(name);
    assert.ok(!Object.isUndefined(handler), name);
    return await handler.handleAsync(new RequestContext("test", payload, new AbortController().signal, 1));
  };
  const callFromAsync = async (name: string, payload: JsonValue, window: number): Promise<JsonValue> => {
    const handler = supervisor.methods.get(name);
    assert.ok(!Object.isUndefined(handler), name);
    return await handler.handleAsync(new RequestContext("test", payload, new AbortController().signal, 1, window));
  };
  const linesOf = (fake: FakeRuntimePartContext): string[] => fake.log.callsOf("write").map(t => String(t[0]));
  const failure = (code: DesktopCode, gitCode: FailureCode): ((error: unknown) => boolean) => (error: unknown): boolean => {
    assert.ok(error instanceof MethodFailureException);
    assert.equal(error.failure.code, code);
    assert.equal(error.failure.details?.["code"], gitCode);
    return true;
  };

  it("registers exactly the methods module.json declares, since Noldova Desktop refuses an undeclared one and the module then fails to load", () => {
    const declaration = JsonReader.fromValue(JSON.parse(readFileSync(new URL("../module.json", import.meta.url), "utf8")));
    assert.deepEqual([...supervisor.methods.keys()].sort(), [...declaration.readObject("contributes").readStringArray("methods")].sort());
  });

  it("declares the worktrees table's migration", () => {
    assert.deepEqual(part.migrations, [WorktreeTable.migration]);
  });

  it("runs nothing and changes nothing on disk at activation when no worktree is recorded", async () => {
    const snapshotAsync = async (): Promise<string[]> => {
      const names = await readdir(repository.root, { recursive: true });
      return await Promise.all(names.sort().map(async t => `${t} ${(await stat(path.join(repository.root, t))).mtimeMs}`));
    };
    const before = await snapshotAsync();
    const started = supervisor.requests.length;
    const fresh = supervisor.createContext();
    const other = new RuntimePart();

    await other.activateAsync(fresh);
    await other.deactivateAsync();

    assert.equal(supervisor.requests.length, started);
    assert.deepEqual(linesOf(fresh), []);
    assert.deepEqual(new WorktreeTable(fresh.database).readAll(), []);
    assert.deepEqual(await snapshotAsync(), before);
  });

  it("keeps SQLite's lock on the app's own database when a repository holds it", async test => {
    test.skip(process.platform === "win32", "Closing a file on Windows keeps the process's locks on it.");
    const file = path.join(repository.folder, "notes.txt");
    await link(supervisor.databaseFile, file);
    const before = DatabaseLock.read(file);

    const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder, counted: true }));
    const texts = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, { folder: repository.folder, path: "notes.txt", staged: false }));
    const save = { folder: repository.folder, path: "notes.txt", text: "x\n", expected: "", basedOn: status.fingerprint };
    await assert.rejects(async () => supervisor.methods.get(GitNames.saveFileMethod)?.handleAsync(
      new RequestContext(ShellClients.mainProcess, save, new AbortController().signal, 1, 2)), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    const after = DatabaseLock.read(file);
    await readFile(file);

    assert.deepEqual([status.entries.map(t => [t.path, t.worktreeCounts]), texts.binary, before, after, DatabaseLock.read(file)],
      [[["notes.txt", null]], true, "held", "held", "free"]);
  });

  it("clears a pending worktree record at activation, whose create never finished", async () => {
    const top = await realpath(repository.folder);
    const folder = path.join(repository.root, "work", "1f2e");
    const base = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const fresh = supervisor.createContext();
    new WorktreeTable(fresh.database).insertPending(new WorktreeRecord("k1", top, folder, "noldova/1f2e", base));
    const other = new RuntimePart();

    await other.activateAsync(fresh);
    await other.deactivateAsync();

    assert.deepEqual(new WorktreeTable(fresh.database).readAll(), []);
    assert.deepEqual(linesOf(fresh), [`Cleared the record of the worktree at ${folder}, whose folder or git entry is gone or was never completed.`]);
  });

  it("rejects its activation, staying inactive and registering nothing, when a stored worktree record holds an invalid state", async () => {
    const top = await realpath(repository.folder);
    const fresh = supervisor.createContext();
    new WorktreeTable(fresh.database).insertPending(new WorktreeRecord("k1", top, path.join(repository.root, "work", "1f2e"), "noldova/1f2e", "a".repeat(40)));
    fresh.database.run("PRAGMA ignore_check_constraints = ON");
    fresh.database.run("UPDATE worktrees SET state = 'Broken'");
    const other = new RuntimePart();

    await assert.rejects(other.activateAsync(fresh), (error: unknown) =>
      error instanceof ColumnInvalidException && error.message === "The module's worktree records hold an invalid state.");

    assert.deepEqual([other.isActive, fresh.callsOf("registerMethod").length, fresh.tools.callsOf("register").length, linesOf(fresh)], [false, 0, 0, []]);
  });

  it("is active from its activation until its deactivation", async () => {
    const other = new RuntimePart();
    const states: boolean[] = [other.isActive];
    await other.activateAsync(supervisor.createContext());
    states.push(other.isActive);
    await other.deactivateAsync();
    states.push(other.isActive);
    await new RuntimePart().deactivateAsync();

    assert.deepEqual(states, [false, true, false]);
  });

  it("stays inactive, offering no tools, when its activation fails", async () => {
    const other = new RuntimePart();
    const fresh = supervisor.createContext();
    const refused = new Error("Registration refused.");
    fresh.answer("registerMethod", name => {
      if (name === GitNames.pullMethod)
        throw refused;
    });

    await assert.rejects(other.activateAsync(fresh), refused);

    assert.deepEqual([other.isActive, fresh.tools.callsOf("register").length], [false, 0]);
  });

  it("stays inactive when Noldova Desktop refuses one of its tools", async () => {
    const other = new RuntimePart();
    const fresh = supervisor.createContext();
    const refused = new Error("Tool refused.");
    fresh.tools.answer("register", () => {
      throw refused;
    });

    await assert.rejects(other.activateAsync(fresh), refused);

    assert.deepEqual([other.isActive, fresh.tools.callsOf("register").length], [false, 1]);
  });

  it("registers git.status, which answers a folder inside a repository with its status", async () => {
    await repository.writeAsync("a.txt", "changed\n");

    const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder }));

    assert.deepEqual([...supervisor.methods.keys()], [
      GitNames.statusMethod,
      GitNames.statusEntriesMethod,
      GitNames.diffMethod,
      GitNames.diffTotalsMethod,
      GitNames.branchesMethod,
      GitNames.mergedBranchesMethod,
      GitNames.remoteTracksMethod,
      GitNames.logMethod,
      GitNames.graphMethod,
      GitNames.messageReferencesMethod,
      GitNames.commitPathsMethod,
      GitNames.worktreesMethod,
      GitNames.repositoryItemsMethod,
      GitNames.commitDetailMethod,
      GitNames.commitMessageMethod,
      GitNames.commitSignatureMethod,
      GitNames.commitSigningMethod,
      GitNames.pullHooksMethod,
      GitNames.pushDestinationMethod,
      GitNames.avatarMethod,
      GitNames.scanRepositoriesMethod,
      GitNames.conflictMethod,
      GitNames.fileTextsMethod,
      GitNames.markerCheckMethod,
      GitNames.watchMethod,
      GitNames.unwatchMethod,
      GitNames.visibleMethod,
      GitNames.journalMethod,
      GitNames.commandLogMethod,
      GitNames.commandOutputMethod,
      GitNames.loadDiffMethod,
      GitNames.stageMethod,
      GitNames.cancelStageMethod,
      GitNames.unstageMethod,
      GitNames.discardMethod,
      GitNames.createBranchMethod,
      GitNames.switchBranchMethod,
      GitNames.commitMethod,
      GitNames.amendMethod,
      GitNames.pushMethod,
      GitNames.pullMethod,
      GitNames.cherryPickMethod,
      GitNames.createBranchAtMethod,
      GitNames.renameBranchMethod,
      GitNames.deleteBranchMethod,
      GitNames.createTagMethod,
      GitNames.deleteTagMethod,
      GitNames.stageLinesMethod,
      GitNames.unstageLinesMethod,
      GitNames.stageChangeMethod,
      GitNames.unstageChangeMethod,
      GitNames.revertMethod,
      GitNames.undoMethod,
      GitNames.cancelUndoMethod,
      GitNames.resetMethod,
      GitNames.undoCommitMethod,
      GitNames.forcePushMethod,
      GitNames.resolveConflictMethod,
      GitNames.saveFileMethod,
      GitNames.continueOperationMethod,
      GitNames.abortOperationMethod,
      GitNames.skipOperationMethod,
      GitNames.predictMethod,
      GitNames.rebasePlanMethod,
      GitNames.rebaseCheckMethod,
      GitNames.mergeMethod,
      GitNames.rebaseMethod,
      GitNames.fetchMethod,
      GitNames.stashMethod,
      GitNames.stashApplyMethod,
      GitNames.stashPopMethod,
      GitNames.stashDropMethod,
      GitNames.cloneMethod,
      GitNames.initMethod,
      GitNames.cancelCloneMethod
    ]);
    assert.equal(status.branch, "main");
    assert.deepEqual(status.entries.map(t => t.path), ["a.txt"]);
  });

  it("registers git.statusEntries, which refuses as Stale a page of a status it holds no pages of, as one that fits a single answer", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder }));

    assert.equal(status.more, false);
    await assert.rejects(callAsync(GitNames.statusEntriesMethod, { folder: repository.folder, fingerprint: status.fingerprint, skip: 1 }),
      failure(DesktopCode.Conflict, FailureCode.Stale));
  });

  it("answers git.status uncounted, every line count null and the same fingerprint, without waiting for a counted read of the folder still running", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    const counted = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder }));
    const held = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const original = StatusReader.prototype.countAsync;
    const reads = vi.spyOn(StatusReader.prototype, "countAsync").mockImplementation(async function (this: StatusReader, ...values: Parameters<StatusReader["countAsync"]>) {
      started.resolve();
      await held.promise;
      return await original.apply(this, values);
    });
    onTestFinished(() => reads.mockRestore());
    const waiting = callAsync(GitNames.statusMethod, { folder: repository.folder });
    await started.promise;

    const uncounted = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder, counted: false }));
    held.resolve();

    assert.deepEqual([uncounted.entries.map(t => [t.path, t.worktreeCounts]), uncounted.fingerprint], [[["a.txt", null]], counted.fingerprint]);
    assert.deepEqual(counted.entries.map(t => [t.path, t.worktreeCounts?.toJson()]), [["a.txt", { added: 1, removed: 1 }]]);
    assert.equal(GitStatus.fromJson(await waiting).fingerprint, counted.fingerprint);
  });

  it("publishes git.repositories, whose status read answers, for the modules that depend on git", async () => {
    await repository.writeAsync("a.txt", "changed\n");

    const service = supervisor.services.get(GitNames.repositoriesService);
    assert.ok(service instanceof GitRepositories);
    const status = await service.readStatusAsync(repository.folder, new AbortController().signal);

    assert.deepEqual([[...supervisor.services.keys()], status.branch, status.entries.map(t => t.path)], [[GitNames.repositoriesService], "main", ["a.txt"]]);
  });

  it("registers git.diff, which answers the scope's diff, git.diffTotals, which counts it, and git.branches, which answers the branches and remotes", async () => {
    await repository.writeAsync("a.txt", "changed" + String.fromCharCode(10));
    await repository.runGitAsync(["branch", "feature"]);

    const diff = GitDiff.fromJson(await callAsync(GitNames.diffMethod, { folder: repository.folder, scope: { kind: DiffScopeKind.Worktree } }));
    const totals = await callAsync(GitNames.diffTotalsMethod, { folder: repository.folder, scope: { kind: DiffScopeKind.Worktree } });
    const branches = await callAsync(GitNames.branchesMethod, { folder: repository.folder });

    assert.deepEqual([diff.files.map(t => t.path), totals], [["a.txt"], { files: 1, added: 1, removed: 1 }]);
    const tip: string = (await repository.runGitAsync(["rev-parse", "main"])).trim();
    const committedAt: string = (await repository.runGitAsync(["log", "-1", "--format=%cI", "main"])).trim();
    assert.deepEqual(branches, { current: "main", branches: ["feature", "main"], remotes: [], remoteBranches: [], tracks: [],
      tips: [{ branch: "feature", id: tip, committedAt }, { branch: "main", id: tip, committedAt }] });
  });

  it("reads and counts only the named file's diff when git.diff and git.diffTotals get a path", async () => {
    await repository.writeAsync("a.txt", "changed" + String.fromCharCode(10));
    await repository.writeAsync("b.txt", "first" + String.fromCharCode(10));
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "-m", "b"]);
    await repository.writeAsync("b.txt", "second" + String.fromCharCode(10) + "third" + String.fromCharCode(10));

    const diff = GitDiff.fromJson(await callAsync(GitNames.diffMethod, { folder: repository.folder, scope: { kind: DiffScopeKind.Worktree }, path: "b.txt" }));
    const totals = await callAsync(GitNames.diffTotalsMethod, { folder: repository.folder, scope: { kind: DiffScopeKind.Worktree }, path: "b.txt" });

    assert.deepEqual([diff.files.map(t => t.path), totals], [["b.txt"], { files: 1, added: 2, removed: 1 }]);
  });

  it("registers git.mergedBranches, which answers the local branches merged into the branch a remote's HEAD names", async () => {
    await repository.runGitAsync(["remote", "add", "origin", "https://host/c/d"]);
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", "HEAD"]);
    await repository.runGitAsync(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);

    const answer = GitMergedBranches.fromJson(await callAsync(GitNames.mergedBranchesMethod, { folder: repository.folder }));

    assert.deepEqual(answer, new GitMergedBranches("origin/main", ["main"]));
  });

  it("registers git.remoteTracks, which answers how far each remote branch is ahead of and behind HEAD on a git from 2.41", async () => {
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/old", "HEAD"]);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "--message", "Ahead"]);

    const answer = GitRemoteTracks.fromJson(await callAsync(GitNames.remoteTracksMethod, { folder: repository.folder }));

    assert.deepEqual(answer, new GitRemoteTracks(await repository.hasGitAsync(new GitVersion(2, 41)) ? [new GitBranchTrack("origin/old", 0, 1)] : []));
  });

  it("registers git.log, which answers HEAD's newest commits up to the limit", async () => {
    const log = GitLog.fromJson(await callAsync(GitNames.logMethod, { folder: repository.folder, limit: 1 }));

    assert.deepEqual([log.commits.map(t => t.subject), log.truncated], [["Start"], false]);
    await assert.rejects(callAsync(GitNames.logMethod, { folder: repository.folder, limit: 0 }), failure(DesktopCode.InvalidParams, FailureCode.Refused));
  });

  it("registers git.worktrees, which answers the repository's worktrees", async () => {
    const answer = GitWorktrees.fromJson(await callAsync(GitNames.worktreesMethod, { folder: repository.folder }));

    assert.deepEqual(answer.worktrees.map(t => [path.resolve(t.path), t.branch]), [[path.resolve(repository.folder), "main"]]);
  });

  it("registers git.graph, which answers a page of every branch's commits with their labels", async () => {
    const answer = GitGraph.fromJson(await callAsync(GitNames.graphMethod, { folder: repository.folder, limit: 10, skip: 0 }));

    assert.deepEqual([answer.commits.map(t => t.commit.subject), answer.commits[0]?.refs.map(t => t.name), answer.truncated], [["Start"], ["main", "main"], false]);
  });

  it("registers git.messageReferences, which answers the commits whose messages name AB#N", async () => {
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Guard tag case", "-m", "Fixes AB#7531."]);
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = GitMessageReferences.fromJson(await callAsync(GitNames.messageReferencesMethod, { folder: repository.folder, kind: "AzureBoards", limit: 10 }));

    assert.deepEqual(answer, new GitMessageReferences([new GitMessageReference(id, [7531])], false));
  });

  it("registers git.commitPaths, which answers the paths each commit of a page of the graph changed", async () => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.runGitAsync(["add", "b.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = GitCommitPaths.fromJson(await callAsync(GitNames.commitPathsMethod, { folder: repository.folder, limit: 1, skip: 0 }));

    assert.deepEqual(answer, new GitCommitPaths([new GitCommitPath(id, ["b.txt"])]));
  });

  it("registers git.repositoryItems, which answers the repository's tags, stashes and submodules", async () => {
    await repository.runGitAsync(["tag", "v1"]);
    const head = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = await callAsync(GitNames.repositoryItemsMethod, { folder: repository.folder });

    assert.deepEqual(answer, { tags: [{ name: "v1", id: head, object: head }], stashes: [], submodules: [], truncated: false });
  });

  it("registers git.commitDetail, which answers a commit's body and committer", async () => {
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = GitCommitDetail.fromJson(await callAsync(GitNames.commitDetailMethod, { folder: repository.folder, id }));

    assert.deepEqual([answer.id, answer.body, answer.truncated], [id, "", false]);
  });

  it("registers git.commitMessage, which answers a commit's whole message", async () => {
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = GitCommitMessage.fromJson(await callAsync(GitNames.commitMessageMethod, { folder: repository.folder, id }));

    assert.deepEqual(answer, new GitCommitMessage(id, (await repository.runGitAsync(["log", "-1", "--format=%B"])).trimEnd()));
  });

  it("registers git.commitSignature, which answers whether a commit is signed", async () => {
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const answer = GitCommitSignature.fromJson(await callAsync(GitNames.commitSignatureMethod, { folder: repository.folder, id }));

    assert.deepEqual(answer, new GitCommitSignature(id, SignatureState.None, null, null));
  });

  it("registers git.commitSigning, which answers whether a commit will be signed and with which format", async () => {
    await repository.runGitAsync(["config", "--local", "commit.gpgsign", "true"]);
    await repository.runGitAsync(["config", "--local", "gpg.format", "ssh"]);

    const answer = GitCommitSigning.fromJson(await callAsync(GitNames.commitSigningMethod, { folder: repository.folder }));

    assert.deepEqual(answer, new GitCommitSigning(true, SigningFormat.Ssh));
  });

  it("registers git.pullHooks, which answers the repository's hooks that a pull runs", async () => {
    assert.deepEqual(await callAsync(GitNames.pullHooksMethod, { folder: repository.folder }), { hooks: [] });
    const hook = path.join(repository.gitFolder, "hooks", "post-merge");
    await writeFile(hook, "#!/bin/sh\nexit 0\n");
    await chmod(hook, 0o755);

    assert.deepEqual(await callAsync(GitNames.pullHooksMethod, { folder: repository.folder }), { hooks: ["post-merge"] });
  });

  it("says when a window starts watching a repository which file an earlier run's save left cut short", async () => {
    const folders = new RepositoryFolders(repository.folder, repository.gitFolder, repository.gitFolder);
    const target = path.join(await realpath(repository.folder), "a.txt");
    const kept = await UnfinishedSave.keepAsync(new FileCopier(new MissingProgram(), "linux"), folders, target, Buffer.from("old\n"), Buffer.from("new\n"));
    const folder = path.dirname(kept.file ?? assert.fail("Nothing was kept."));
    await rename(folder, folder.replace(`-${UnfinishedSave.session}-`, "-00000000-"));
    context.answer("postNotification", () => new NotificationHandle("n1", () => true, () => undefined));

    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);

    assert.deepEqual(context.callsOf("postNotification").map(([t]) => t instanceof NotificationPost ? [t.kind.toString(), t.title] : t),
      [["git.actionWarning", "A file save was cut short"]]);
  });

  it("registers git.scanRepositories, which answers that a repository is one, with its top folder, and lists the repositories in a folder's subfolders, and refuses a call without a folder", async () => {
    const parent = path.join(repository.root, "scanned");
    await mkdir(path.join(parent, "site", ".git"), { recursive: true });

    assert.deepEqual(await callAsync(GitNames.scanRepositoriesMethod, { folder: repository.folder }), { end: "Repository", repositories: [path.resolve(repository.folder)] });
    assert.deepEqual(await callAsync(GitNames.scanRepositoriesMethod, { folder: parent }), { end: "Complete", repositories: [path.join(parent, "site")] });
    await assert.rejects(callAsync(GitNames.scanRepositoriesMethod, {}), { name: "JsonException", path: "$.folder" });
  });

  it("registers git.avatar, which answers an author's Gravatar picture as a data address, and refuses a call without an email", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string): Promise<Response> => {
      asked.push(url);
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "image/png" } });
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    assert.deepEqual(await callAsync(GitNames.avatarMethod, { email: "kim@example.com" }), { image: "data:image/png;base64,AQID" });
    assert.equal(asked.length, 1);
    await assert.rejects(callAsync(GitNames.avatarMethod, {}), { name: "JsonException", path: "$.email" });
  });

  it("answers no picture and asks Gravatar nothing while the Gravatar setting is off", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string): Promise<Response> => {
      asked.push(url);
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "image/png" } });
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    context.settings.answer("read", (name: string) => name === "git.gravatar" ? false : null);

    assert.deepEqual([await callAsync(GitNames.avatarMethod, { email: "kim@example.com" }), asked], [{ image: null }, []]);
  });

  it("registers git.watch and git.unwatch and declares git.changed, which each window watching a folder of a changed repository hears, answering a watch once it has started", async () => {
    const changed = [GitNames.changedEvent, 1, 2, { folder: repository.folder }];
    const order: string[] = [];
    const startedAsync = ChangeMonitor.prototype.startedAsync;
    const spy = vi.spyOn(ChangeMonitor.prototype, "startedAsync").mockImplementation(async function (this: ChangeMonitor, key: string) {
      const start = await startedAsync.call(this, key);
      order.push(start);
      return start;
    });
    onTestFinished(() => spy.mockRestore());

    assert.deepEqual(context.callsOf("declareEvent").map(t => t[0]), [GitNames.changedEvent, GitNames.statusStoppedEvent, GitNames.stageProgressEvent, GitNames.undoProgressEvent, GitNames.cloneProgressEvent]);
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);
    order.push("answered");
    FileEventsFixture.requireWatchHeard(linesOf(context));
    assert.deepEqual(order, [WatchStart.Seen, "answered"]);
    await supervisor.publishedToAsync(2);
    assert.deepEqual(supervisor.published[0], changed);
    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 3), null);
    await repository.writeAsync("a.txt", "changed" + String.fromCharCode(10));
    await repository.runGitAsync(["commit", "--quiet", "-am", "Changed"]);
    await supervisor.publishedToAsync(3);
    assert.deepEqual(supervisor.published.filter(t => t[2] === 3)[0], [GitNames.changedEvent, 1, 3, { folder: repository.folder }]);

    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 3), null);
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 3), null);
    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);
    await context.raiseClientClosedAsync(new ClientClosure(1, null));
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);
  });

  it("checks a repository only while a window that watches it shows, as each says by git.visible", async () => {
    const setVisible = vi.spyOn(ChangeMonitor.prototype, "setVisible");
    onTestFinished(() => setVisible.mockRestore());
    const shows = (): unknown => setVisible.mock.lastCall?.[1];
    const seen: unknown[] = [];
    assert.equal(await callFromAsync(GitNames.visibleMethod, { visible: false }, 2), null);
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    seen.push(shows());
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 3);
    seen.push(shows());
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 3);
    seen.push(shows());
    await callFromAsync(GitNames.visibleMethod, { visible: true }, 2);
    seen.push(shows());

    assert.deepEqual(seen, [false, true, false, true]);
    await assert.rejects(callFromAsync(GitNames.visibleMethod, { visible: 1 }, 2), { name: "JsonException" });
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2);
  });

  it("tells each window watching a repository by git.statusStopped that git took too long to read its status, but not that the read failed otherwise", async () => {
    // The watch's own check would answer the reads below with the status it found.
    const check = vi.spyOn(StatusReader.prototype, "checkAsync").mockRejectedValue(new Error("no check"));
    onTestFinished(() => check.mockRestore());
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    const read = vi.spyOn(StatusReader.prototype, "readUncountedAsync").mockRejectedValue(new Error("broken"));
    onTestFinished(() => read.mockRestore());
    const stopped = (): unknown[] => supervisor.published.filter(t => t[0] === GitNames.statusStoppedEvent);

    // The other failure comes first, since a watch that has stopped tells no second stop.
    await assert.rejects(callFromAsync(GitNames.statusMethod, { folder: repository.folder }, 2));
    assert.deepEqual(stopped(), []);

    read.mockRejectedValue(new ProgramTimedOutException("git", 30_000));
    await assert.rejects(callFromAsync(GitNames.statusMethod, { folder: repository.folder }, 2), (error: unknown) =>
      error instanceof MethodFailureException && error.failure.details?.["code"] === FailureCode.TimedOut);
    assert.deepEqual(stopped(), [[GitNames.statusStoppedEvent, 1, 2, { folder: repository.folder }]]);
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2);
  });

  it("answers the counted and uncounted reads a changed event starts by the run that found the change", async () => {
    const clock = vi.spyOn(SystemClock.prototype, "now").mockReturnValue(1_000_000);
    onTestFinished(() => clock.mockRestore());
    await repository.writeAsync("a.txt", "changed\n");
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    await supervisor.publishedToAsync(2);
    const runs = (): number => supervisor.requests.filter(t => t.arguments.includes("status")).length;
    const before = runs();

    const answers = await Promise.all([true, false].map(async counted => GitStatus.fromJson(await callFromAsync(GitNames.statusMethod, { folder: repository.folder, counted }, 2))));

    assert.deepEqual([before, runs(), answers.map(t => t.entries.map(u => [u.path, Object.isNull(u.worktreeCounts)]))], [1, 1, [[["a.txt", false]], [["a.txt", true]]]]);
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2);
  });

  it("runs git status once for the lists and their line counts after a write, in a worktree whose files aren't watched", async () => {
    const recent = vi.spyOn(ChangeMonitor.prototype, "recentOf").mockReturnValue(null);
    onTestFinished(() => recent.mockRestore());
    const check = vi.spyOn(StatusReader.prototype, "checkAsync").mockRejectedValue(new Error("no check"));
    onTestFinished(() => check.mockRestore());
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    await repository.writeAsync("a.txt", "changed\n");
    const shown = GitStatus.fromJson(await callFromAsync(GitNames.statusMethod, { folder: repository.folder, counted: false }, 2));
    const stage = supervisor.methods.get(GitNames.stageMethod);
    assert.ok(!Object.isUndefined(stage));
    await stage.handleAsync(new RequestContext(ShellClients.mainProcess, { folder: repository.folder, paths: ["a.txt"], basedOn: shown.fingerprint },
      new AbortController().signal, 1, 2));
    const runs = (): number => supervisor.requests.filter(t => t.arguments.includes("status")).length;
    const before = runs();

    const answers: GitStatus[] = [];
    for (const counted of [false, true])
      answers.push(GitStatus.fromJson(await callFromAsync(GitNames.statusMethod, { folder: repository.folder, counted }, 2)));

    assert.deepEqual([runs() - before, answers.map(t => t.entries.map(u => [u.path, Object.isNull(u.indexCounts)]))], [1, [[["a.txt", true]], [["a.txt", false]]]]);
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2);
  });

  it("runs git status once for the lists and the line counts of two windows after a write, though the second asks while the first is read, and again after the next", async () => {
    const treeWatch = vi.spyOn(Resources, "treeWatchOf").mockReturnValue(TreeWatch.None);
    onTestFinished(() => treeWatch.mockRestore());
    const check = vi.spyOn(StatusReader.prototype, "checkAsync").mockRejectedValue(new Error("no check"));
    onTestFinished(() => check.mockRestore());
    const clock = vi.spyOn(SystemClock.prototype, "now").mockReturnValue(1_000_000);
    onTestFinished(() => clock.mockRestore());
    const polled = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => polled.disposeAsync());
    polled.context.answer("findService", () => null);
    polled.context.settings.answer("read", () => null);
    const other = new RuntimePart();
    await other.activateAsync(polled.context);
    cleanUps.add(() => other.deactivateAsync());
    const callPolledAsync = async (name: string, payload: JsonValue, window: number): Promise<JsonValue> => {
      const handler = polled.methods.get(name);
      assert.ok(!Object.isUndefined(handler), name);
      return await handler.handleAsync(new RequestContext(ShellClients.mainProcess, payload, new AbortController().signal, 1, window));
    };
    const readAsync = async (counted: boolean, window: number): Promise<GitStatus> =>
      GitStatus.fromJson(await callPolledAsync(GitNames.statusMethod, { folder: repository.folder, counted }, window));
    const runs = (): number => polled.requests.filter(t => t.arguments.includes("status")).length;
    for (const window of [2, 3])
      await callPolledAsync(GitNames.watchMethod, { folder: repository.folder }, window);
    await repository.writeAsync("a.txt", "changed\n");
    let shown = await readAsync(false, 2);
    const original = StatusReader.prototype.readUncountedAsync;
    const results: unknown[] = [];

    for (const [method, isStaged] of [[GitNames.stageMethod, true], [GitNames.unstageMethod, false]] as const) {
      await callPolledAsync(method, { folder: repository.folder, paths: ["a.txt"], basedOn: shown.fingerprint }, 2);
      const started = Promise.withResolvers<void>();
      const held = Promise.withResolvers<void>();
      const read = vi.spyOn(StatusReader.prototype, "readUncountedAsync").mockImplementation(async function (this: StatusReader, ...values) {
        started.resolve();
        await held.promise;
        return await original.apply(this, values);
      });
      cleanUps.add(() => {
        held.resolve();
        read.mockRestore();
      });
      const before = runs();
      const first = readAsync(false, 2);
      await Promise.race([started.promise, first.then(() => assert.fail("The first list was answered without a read."))]);
      const second = readAsync(false, 3);
      held.resolve();
      const lists = await Promise.all([first, second]);
      const counts = await Promise.all([2, 3].map(t => readAsync(true, t)));
      results.push([runs() - before, [...lists, ...counts].map(t => t.entries.map(u => !Object.isNull(isStaged ? u.indexCounts : u.worktreeCounts)).join())]);
      read.mockRestore();
      [shown] = lists;
    }

    assert.deepEqual(results, [[1, ["false", "false", "true", "true"]], [1, ["false", "false", "true", "true"]]]);
  });

  it("ends a check once the last window showing its repository closes, though a hidden one still watches it, and starts one as that one shows", async () => {
    const signals: AbortSignal[] = [];
    const check = vi.spyOn(StatusReader.prototype, "checkAsync").mockImplementation((_folders, signal) => new Promise((_, reject) => {
      signals.push(signal);
      signal.addEventListener("abort", () => reject(new Error("The check ended.")));
    }));
    onTestFinished(() => check.mockRestore());
    await callFromAsync(GitNames.visibleMethod, { visible: false }, 3);
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 3);
    await vi.waitFor(() => assert.equal(signals.length, 1), 10_000);
    const whileShown = signals[0]?.aborted;

    await context.raiseClientClosedAsync(new ClientClosure(1, 2));
    const whileHidden = [signals.length, signals[0]?.aborted];
    await callFromAsync(GitNames.visibleMethod, { visible: true }, 3);
    await vi.waitFor(() => assert.equal(signals.length, 2), 10_000);

    assert.deepEqual([whileShown, whileHidden, signals[1]?.aborted], [false, [1, true], false]);
    await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 3);
  });

  it("closes none of Node's watches on macOS as a watch ends, since such a close can hold the runtime for as long as the system doesn't answer", async () => {
    const own = watch(repository.root, { persistent: false });
    const prototype: Pick<FSWatcher, "close"> = Object.getPrototypeOf(own);
    own.close();
    const closing = vi.spyOn(prototype, "close");
    onTestFinished(() => closing.mockRestore());

    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);

    assert.equal(closing.mock.calls.length > 0, process.platform !== "darwin");
  });

  it("cancels a watch whose unwatch, or whose window's closure, comes while its repository is read", async () => {
    const heard = (window: number): number => supervisor.published.filter(t => t[2] === window).length;
    const unwatched = callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2);
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);
    assert.equal(await unwatched, null);
    const closed = callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 4);
    await context.raiseClientClosedAsync(new ClientClosure(1, 4));
    assert.equal(await closed, null);

    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 3), null);
    await supervisor.publishedToAsync(3);
    assert.deepEqual([heard(2), heard(4)], [0, 0]);
  });

  it("forgets a watch whose start failed, stopping its monitor, so a window's Check again starts it afresh and one unwatch ends it", async () => {
    const watching = vi.spyOn(ChangeMonitor.prototype, "watch");
    const unwatching = vi.spyOn(ChangeMonitor.prototype, "unwatch");
    const starting = vi.spyOn(ChangeMonitor.prototype, "startedAsync").mockRejectedValueOnce(new Error("no start"));
    onTestFinished(() => [watching, unwatching, starting].forEach(t => t.mockRestore()));

    await assert.rejects(callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2));
    const afterFailure = [watching.mock.calls.length, unwatching.mock.calls.length];
    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);
    const afterUnwatch = unwatching.mock.calls.length;
    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: repository.folder }, 2), null);

    assert.deepEqual([afterFailure, watching.mock.calls.length, afterUnwatch], [[1, 2], 3, 4]);
  });

  it("starts no watch for a request cancelled while its repository is read", async () => {
    const watching = vi.spyOn(ChangeMonitor.prototype, "watch");
    onTestFinished(() => watching.mockRestore());
    const handler = supervisor.methods.get(GitNames.watchMethod);
    assert.ok(!Object.isUndefined(handler));
    const cancelled = new AbortController();
    cancelled.abort();

    await assert.rejects(handler.handleAsync(new RequestContext("test", { folder: repository.folder }, cancelled.signal, 1, 2)));
    const afterCancel = watching.mock.calls.length;
    assert.equal(await callFromAsync(GitNames.unwatchMethod, { folder: repository.folder }, 2), null);

    assert.deepEqual([afterCancel, watching.mock.calls.length], [0, 0]);
  });

  it("watches a repository that keeps its refs in a reftable, so a window hears its branch move there", async context => {
    context.skip(!(await repository.hasGitAsync(new GitVersion(2, 45))), "git keeps refs in a reftable from 2.45; an older git can't make or read one.");
    const reftable = path.join(repository.root, "reftable");
    await repository.runGitAsync(["init", "--quiet", "--ref-format=reftable", reftable]);
    await repository.runGitAsync(["-C", reftable, "commit", "--quiet", "--allow-empty", "-m", "First"]);

    assert.equal(await callFromAsync(GitNames.watchMethod, { folder: reftable }, 5), null);
    await supervisor.publishedToAsync(5);
    supervisor.published.splice(0);
    const tree = (await repository.runGitAsync(["-C", reftable, "rev-parse", "HEAD^{tree}"])).trim();
    const next = (await repository.runGitAsync(["-C", reftable, "commit-tree", tree, "-p", "HEAD", "-m", "Second"])).trim();
    await repository.runGitAsync(["-C", reftable, "update-ref", "HEAD", next]);
    await supervisor.publishedToAsync(5);

    assert.deepEqual(supervisor.published.filter(t => t[2] === 5)[0], [GitNames.changedEvent, 1, 5, { folder: reftable }]);
  });

  it("answers git.watch's failures as git.status's: refused parameters as invalid, and a folder outside a repository as not found", async () => {
    await assert.rejects(callFromAsync(GitNames.watchMethod, { folder: "relative" }, 2), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(callFromAsync(GitNames.watchMethod, { folder: repository.home }, 2), failure(DesktopCode.NotFound, FailureCode.NotRepository));
    await assert.rejects(callFromAsync(GitNames.unwatchMethod, { folder: "relative" }, 2), failure(DesktopCode.InvalidParams, FailureCode.Refused));
  });

  it("answers git.status's failures with Noldova Desktop's codes: refused parameters as invalid, and a folder outside a repository as not found", async () => {
    await assert.rejects(callAsync(GitNames.statusMethod, { folder: "relative" }), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(callAsync(GitNames.statusMethod, { folder: repository.home }), failure(DesktopCode.NotFound, FailureCode.NotRepository));
  });

  describe("its write methods", () => {
    const writeAsync = async (name: string, payload: JsonValue, client: string = ShellClients.mainProcess, window: number | null = 2): Promise<JsonValue> => {
      const handler = supervisor.methods.get(name);
      assert.ok(!Object.isUndefined(handler), name);
      return await handler.handleAsync(new RequestContext(client, payload, new AbortController().signal, 1, window));
    };
    const basedOnAsync = async (): Promise<string> => GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder })).fingerprint;

    const stageRenameAsync = async (): Promise<void> => {
      const text = Array.from({ length: 100 }, (_, index) => `Line ${index}\n`).join("");
      await repository.writeAsync("a.txt", text);
      await repository.runGitAsync(["commit", "--quiet", "-am", "Write the original"]);
      await mkdir(path.join(repository.folder, "docs"));
      await repository.runGitAsync(["mv", "a.txt", "docs/new.txt"]);
      await repository.writeAsync("docs/new.txt", text.replace("Line 50", "Edited line"));
      await repository.runGitAsync(["add", "docs/new.txt"]);
    };

    it("reads the same staged rename and edit for the destination as for the full comparison", async () => {
      await stageRenameAsync();
      const query = { folder: repository.folder, scope: { kind: DiffScopeKind.Staged } };
      const full = GitDiff.fromJson(await callAsync(GitNames.diffMethod, query));
      const one = GitDiff.fromJson(await callAsync(GitNames.diffMethod, { ...query, path: "docs/new.txt", originalPath: "a.txt" }));

      assert.deepEqual(full.files.map(t => [t.oldPath, t.path, t.hunks.length]), [["a.txt", "docs/new.txt", 1]]);
      assert.deepEqual(one.files, full.files);
    });

    it("reads a staged rename's texts from both its paths and unstages its one change, and leaves the rename staged", async () => {
      await stageRenameAsync();
      const folder = repository.folder;
      const query = { folder, path: "docs/new.txt", staged: true, originalPath: "a.txt" };
      const texts = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, query));
      const change = { folder, path: "docs/new.txt", originalStart: 50, originalEnd: 51, modifiedStart: 50, modifiedEnd: 51,
        original: texts.original, modified: texts.modified, basedOn: await basedOnAsync() };

      await writeAsync(GitNames.unstageChangeMethod, change);
      const after = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, query));

      assert.equal(texts.original.replace("Line 50\n", "Edited line\n"), texts.modified);
      assert.deepEqual([after.original, after.modified], [texts.original, texts.original]);
      assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status"]), "R100\ta.txt\tdocs/new.txt\n");
      await assert.rejects(writeAsync(GitNames.unstageChangeMethod, { ...change, basedOn: await basedOnAsync() }), failure(DesktopCode.Conflict, FailureCode.Stale));
    });

    for (const target of ["docs/new.txt", "docs", "all"]) {
      it(`unstages a rename whose old name isn't UTF-8 through ${target}`, async context => {
        context.skip(process.platform !== "linux", "Only Linux holds a file name that isn't UTF-8.");
        const folder = repository.folder;
        const name = Buffer.concat([Buffer.from("caf"), Buffer.from([0xe9]), Buffer.from(".txt")]);
        const original = Buffer.concat([Buffer.from(`${folder}/`), name]);
        await writeFile(original, "A renamed file.\n");
        await repository.runGitAsync(["add", "-A"]);
        await repository.runGitAsync(["commit", "--quiet", "-m", "Add the original"]);
        await mkdir(path.join(folder, "docs"));
        await rename(original, path.join(folder, "docs/new.txt"));
        await repository.writeAsync("other.txt", "Another file.\n");
        await repository.runGitAsync(["add", "-A"]);
        const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder }));
        assert.equal(status.entries.find(t => t.path === "docs/new.txt")?.originalPathBytes, name.toString("base64"));
        const all = target === "all";
        await writeAsync(GitNames.unstageMethod, { folder, paths: all ? [] : [target], all, basedOn: status.fingerprint });

        assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status"]), all ? "" : "A\tother.txt\n");
        assert.equal(await readFile(path.join(folder, "docs/new.txt"), "utf8"), "A renamed file.\n");
      });

      it(`unstages both sides of a staged rename through ${target}`, async () => {
        await stageRenameAsync();
        const all = target === "all";
        await writeAsync(GitNames.unstageMethod, {
          folder: repository.folder, paths: all ? [] : [target], all, basedOn: await basedOnAsync()
        });

        assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status"]), "");
        assert.match(await readFile(path.join(repository.folder, "docs/new.txt"), "utf8"), /Edited line/);
      });
    }

    for (const method of [GitNames.stageMethod, GitNames.unstageMethod])
      it(`takes with ${method} exactly the files a folder's row names by their bytes, though two are shown the same`, async () => {
        const folder = repository.folder;
        for (const name of ["dir/b\\377", "dir/b\\376", "dir/b\\375", "dir/c"])
          await repository.stageQuotedAsync(name, "odd\n");
        // Git's first read of a copied repository records its files' times in the index, which would move the status the calls below are based on.
        await repository.runGitAsync(["status"]);
        const stagedAsync = async (): Promise<string> => await repository.runGitAsync(["-c", "core.quotePath=true", "diff", "--cached", "--name-only"]);
        const call = { folder, paths: ["dir/b\ufffd", "dir/b\ufffd"], pathBytes: ["ZGlyL2L/", "ZGlyL2L+"] };

        await assert.rejects(writeAsync(method, { folder, paths: call.paths, basedOn: await basedOnAsync() }), failure(DesktopCode.InvalidParams, FailureCode.Refused));
        await assert.rejects(writeAsync(method, { ...call, pathBytes: ["ZGlyL2L/", ""], basedOn: await basedOnAsync() }), failure(DesktopCode.Conflict, FailureCode.Stale));
        // The text of one changed file with the bytes of another: each is in the status, but not as one file.
        await assert.rejects(writeAsync(method, { folder, paths: ["dir/c", "dir/b\ufffd"], pathBytes: ["ZGlyL2L/", "ZGlyL2L+"], basedOn: await basedOnAsync() }),
          failure(DesktopCode.Conflict, FailureCode.Stale));
        const before = await stagedAsync();
        await writeAsync(method, { ...call, basedOn: await basedOnAsync() });

        // The files aren't in the working folder, so staging them takes them out of the index as unstaging them does.
        assert.deepEqual([before, await stagedAsync()], ['"dir/b\\375"\n"dir/b\\376"\n"dir/b\\377"\ndir/c\n', '"dir/b\\375"\ndir/c\n']);
      });

    it("unstages a file's own row only with the staged change in the folder that replaced it, by their bytes", async () => {
      const folder = repository.folder;
      await repository.stageQuotedAsync("g\\377", "odd\n");
      await repository.runGitAsync(["commit", "--quiet", "-m", "A file"]);
      await repository.runGitAsync(["update-index", "--index-info"], `0 ${"0".repeat(40)}\t"g\\377"\n`);
      await repository.stageQuotedAsync("g\\377/a", "new\n");
      await repository.runGitAsync(["status"]);
      const stagedAsync = async (): Promise<string> => await repository.runGitAsync(["-c", "core.quotePath=true", "diff", "--cached", "--name-only", "--no-renames"]);
      const before = await stagedAsync();

      await assert.rejects(writeAsync(GitNames.unstageMethod, { folder, paths: ["g\ufffd"], pathBytes: ["Z/8="], basedOn: await basedOnAsync() }),
        failure(DesktopCode.InvalidParams, FailureCode.Refused));
      const kept = await stagedAsync();
      await writeAsync(GitNames.unstageMethod, { folder, paths: ["g\ufffd", "g\ufffd/a"], pathBytes: ["Z/8=", "Z/8vYQ=="], basedOn: await basedOnAsync() });

      assert.deepEqual([before, kept, await stagedAsync()], ['"g\\377"\n"g\\377/a"\n', before, ""]);
    });

    it("unstages everything when a folder replaced a file, also as a rename into it", async () => {
      const folder = repository.folder;
      await rm(path.join(folder, "a.txt"));
      await mkdir(path.join(folder, "a.txt"));
      await repository.writeAsync("a.txt/moved.txt", "a\n");
      await repository.runGitAsync(["add", "--all"]);
      const before = await repository.runGitAsync(["diff", "--cached", "--name-status"]);

      await writeAsync(GitNames.unstageMethod, { folder, paths: [], all: true, basedOn: await basedOnAsync() });

      assert.deepEqual([before, await repository.runGitAsync(["diff", "--cached", "--name-status"])], ["R100\ta.txt\ta.txt/moved.txt\n", ""]);
    });

    it("returns no commit id when a post-commit hook switches to another branch at the same commit", async () => {
      const folder = repository.folder;
      const hook = path.join(repository.gitFolder, "hooks", "post-commit");
      await writeFile(hook, "#!/bin/sh\ngit switch --quiet -c other\n");
      await chmod(hook, 0o755);
      await repository.writeAsync("a.txt", "changed\n");
      await writeAsync(GitNames.stageMethod, { folder, paths: ["a.txt"], basedOn: await basedOnAsync() });

      const answer = await writeAsync(GitNames.commitMethod, { folder, message: "Change a", basedOn: await basedOnAsync() });

      assert.equal((await repository.runGitAsync(["branch", "--show-current"])).trim(), "other");
      assert.equal((await repository.runGitAsync(["rev-parse", "HEAD"])).trim(), (await repository.runGitAsync(["rev-parse", "main"])).trim());
      assert.equal(answer, null);
    });

    it("refuses the old force push after switching branches with identical remote tips and a changed lease on the current branch", async () => {
      const folder = repository.folder;
      const remote = path.join(repository.root, "remote.git");
      await repository.runGitAsync(["clone", "--quiet", "--bare", folder, remote]);
      await repository.runGitAsync(["remote", "add", "origin", remote]);
      await repository.runGitAsync(["push", "--quiet", "-u", "origin", "main", "main:refs/heads/other"]);
      await repository.runGitAsync(["fetch", "--quiet", "origin"]);
      await repository.runGitAsync(["branch", "--set-upstream-to=origin/main"]);
      const expected = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["commit", "--quiet", "--amend", "--allow-empty", "-m", "Local A"]);
      const basedOn = await basedOnAsync();
      await repository.runGitAsync(["switch", "-c", "other", "--track", "origin/other"]);
      await repository.runGitAsync(["commit", "--quiet", "--amend", "--allow-empty", "-m", "Local B"]);
      await assert.rejects(writeAsync(GitNames.forcePushMethod, { folder, basedOn, expected }), failure(DesktopCode.Conflict, FailureCode.Stale));
      const local = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await assert.rejects(writeAsync(GitNames.forcePushMethod, { folder, basedOn: await basedOnAsync(), expected: local }), failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.deepEqual((await repository.runGitAsync(["-C", remote, "rev-parse", "main", "other"])).trim().split("\n"), [expected, expected]);
    });

    it("force pushes only to the destination read before, and nothing anywhere once a push goes elsewhere", async () => {
      const folder = repository.folder;
      const remotes = ["remote.git", "other.git"].map(t => path.join(repository.root, t));
      for (const remote of remotes)
        await repository.runGitAsync(["clone", "--quiet", "--bare", folder, remote]);
      await repository.runGitAsync(["remote", "add", "origin", String(remotes[0])]);
      await repository.runGitAsync(["push", "--quiet", "-u", "origin", "main"]);
      const expected = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["commit", "--quiet", "--amend", "--allow-empty", "-m", "Local"]);
      const { id: destination } = GitPushDestination.fromJson(await callAsync(GitNames.pushDestinationMethod, { folder, remote: "origin" }));
      const headsAsync = (): Promise<readonly string[]> => Promise.all(remotes.map(async t => (await repository.runGitAsync(["-C", t, "rev-parse", "main"])).trim()));

      await repository.runGitAsync(["remote", "set-url", "--push", "origin", String(remotes[1])]);
      await assert.rejects(writeAsync(GitNames.forcePushMethod, { folder, basedOn: await basedOnAsync(), expected, destination }), failure(DesktopCode.Conflict, FailureCode.Stale));
      const refused = await headsAsync();
      await repository.runGitAsync(["remote", "set-url", "--push", "origin", String(remotes[0])]);
      await writeAsync(GitNames.forcePushMethod, { folder, basedOn: await basedOnAsync(), expected, destination });

      assert.deepEqual([refused, await headsAsync()], [[expected, expected], [(await repository.runGitAsync(["rev-parse", "HEAD"])).trim(), expected]]);
    });

    const unauthorized = (error: unknown): boolean =>
      error instanceof MethodFailureException && error.failure.code === DesktopCode.Unauthorized
      && error.failure.message === "Only the app writes to a repository for a person's own click; an agent's write goes through its tools.";
    const firstLine = (): Readonly<Record<string, string | number>> => ({
      folder: repository.folder, path: "a.txt", originalStart: 0, originalEnd: 1, modifiedStart: 0, modifiedEnd: 1, original: "a\n", modified: "b\n"
    });
    const writes: IWriteCase[] = [
      { name: GitNames.stageMethod, payload: basedOn => ({ folder: repository.folder, paths: ["a.txt"], basedOn }) },
      { name: GitNames.unstageMethod, payload: basedOn => ({ folder: repository.folder, paths: ["a.txt"], basedOn }) },
      { name: GitNames.discardMethod, payload: basedOn => ({ folder: repository.folder, paths: ["a.txt"], basedOn }) },
      { name: GitNames.createBranchMethod, payload: basedOn => ({ folder: repository.folder, name: "feature", basedOn }) },
      { name: GitNames.switchBranchMethod, payload: basedOn => ({ folder: repository.folder, name: "feature", basedOn }) },
      { name: GitNames.commitMethod, payload: basedOn => ({ folder: repository.folder, message: "Change a", basedOn }) },
      { name: GitNames.amendMethod, payload: basedOn => ({ folder: repository.folder, message: "Change a", basedOn }) },
      { name: GitNames.pushMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.pullMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.cherryPickMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) },
      { name: GitNames.revertMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) },
      { name: GitNames.createBranchAtMethod, payload: basedOn => ({ folder: repository.folder, name: "feature", id: "0".repeat(40), basedOn }) },
      { name: GitNames.renameBranchMethod, payload: basedOn => ({ folder: repository.folder, name: "main", newName: "trunk", basedOn }) },
      { name: GitNames.deleteBranchMethod, payload: basedOn => ({ folder: repository.folder, name: "feature", basedOn }) },
      { name: GitNames.createTagMethod, payload: basedOn => ({ folder: repository.folder, name: "v1", id: "0".repeat(40), basedOn }) },
      { name: GitNames.deleteTagMethod, payload: basedOn => ({ folder: repository.folder, name: "v1", basedOn }) },
      { name: GitNames.stageLinesMethod, payload: basedOn => ({ folder: repository.folder, path: "a.txt", lines: [0], hunks: [], basedOn }) },
      { name: GitNames.unstageLinesMethod, payload: basedOn => ({ folder: repository.folder, path: "a.txt", lines: [0], hunks: [], basedOn }) },
      { name: GitNames.stageChangeMethod, payload: basedOn => ({ ...firstLine(), basedOn }) },
      { name: GitNames.unstageChangeMethod, payload: basedOn => ({ ...firstLine(), basedOn }) },
      { name: GitNames.undoMethod, payload: basedOn => ({ folder: repository.folder, id: "1", basedOn }) },
      { name: GitNames.resetMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), mode: "Soft", basedOn }) },
      { name: GitNames.undoCommitMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.forcePushMethod, payload: basedOn => ({ folder: repository.folder, expected: "0".repeat(40), basedOn }) },
      { name: GitNames.resolveConflictMethod, payload: basedOn => ({ folder: repository.folder, path: "a.txt", resolution: "Ours", text: null, basedOn }) },
      { name: GitNames.saveFileMethod, payload: basedOn => ({ folder: repository.folder, path: "a.txt", text: "saved\n", expected: "changed\n", basedOn }) },
      { name: GitNames.continueOperationMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.abortOperationMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.skipOperationMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.mergeMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) },
      { name: GitNames.rebaseMethod, payload: basedOn => ({ folder: repository.folder, onto: "0".repeat(40), steps: [{ id: "1".repeat(40), action: "Pick", message: null }], updateRefs: false, basedOn }) },
      { name: GitNames.fetchMethod, payload: basedOn => ({ folder: repository.folder, basedOn }) },
      { name: GitNames.stashMethod, payload: basedOn => ({ folder: repository.folder, message: null, includeUntracked: false, basedOn }) },
      { name: GitNames.stashApplyMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) },
      { name: GitNames.stashPopMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) },
      { name: GitNames.stashDropMethod, payload: basedOn => ({ folder: repository.folder, id: "0".repeat(40), basedOn }) }
    ];

    for (const { name, payload } of writes)
      it(`refuses ${name} from any caller but the app's main process acting for a window, before reading its request`, async () => {
        await repository.writeAsync("a.txt", "changed\n");
        const basedOn = await basedOnAsync();

        await assert.rejects(writeAsync(name, payload(basedOn), "test"), unauthorized);
        await assert.rejects(writeAsync(name, payload(basedOn), ShellClients.commandLine), unauthorized);
        await assert.rejects(writeAsync(name, payload(basedOn), ShellClients.mainProcess, null), unauthorized);
        await assert.rejects(writeAsync(name, { refused: true }, "test"), unauthorized);

        assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt\n");
        assert.equal((await repository.runGitAsync(["branch", "--show-current"])).trim(), "main");
      });

    it("names the work each write it runs reports, clone and init too", () => {
      const names: readonly string[] = [...writes.map(t => t.name), GitNames.cloneMethod, GitNames.initMethod];

      assert.deepEqual(names.filter(t => Object.isUndefined(Resources.writeWorks[t])), []);
    });

    it("refuses git.clone, git.init, git.cancelClone, git.cancelUndo, git.cancelStage and git.loadDiff from any caller but the app's main process acting for a window, before reading their request", async () => {
      const copy = path.join(repository.root, "copy");
      const cases: readonly NewWriteCase[] = [new NewWriteCase(GitNames.cloneMethod, { url: repository.folder, folder: copy }), new NewWriteCase(GitNames.initMethod, { folder: copy }),
        new NewWriteCase(GitNames.cancelCloneMethod, { progress: "c1" }), new NewWriteCase(GitNames.cancelUndoMethod, { progress: "u1" }),
        new NewWriteCase(GitNames.cancelStageMethod, { progress: "s1" }),
        new NewWriteCase(GitNames.loadDiffMethod, { folder: repository.folder, scope: { kind: DiffScopeKind.Worktree } })];

      for (const { name, payload } of cases) {
        await assert.rejects(writeAsync(name, payload, "test"), unauthorized);
        await assert.rejects(writeAsync(name, payload, ShellClients.commandLine), unauthorized);
        await assert.rejects(writeAsync(name, payload, ShellClients.mainProcess, null), unauthorized);
        await assert.rejects(writeAsync(name, { refused: true }, "test"), unauthorized);
      }

      await assert.rejects(stat(copy), { code: "ENOENT" });
    });

    it("clones for a person's click, publishing its progress to the window that asked and none for a call without a progress id, journals it as not undoable, and refuses a folder that isn't empty", async () => {
      const copy = path.join(repository.root, "copy");

      assert.equal(await writeAsync(GitNames.cloneMethod, { url: pathToFileURL(repository.folder).href, folder: copy, progress: "c1" }), null);

      const progress = supervisor.published.filter(t => t[0] === GitNames.cloneProgressEvent);
      assert.ok(progress.length > 0);
      assert.ok(progress.every(t => t[1] === 1 && t[2] === 2 && GitCloneProgress.fromJson(t[3]).progress === "c1"));
      assert.equal((await repository.runGitAsync(["-C", copy, "rev-parse", "HEAD"])).trim(), (await repository.runGitAsync(["rev-parse", "HEAD"])).trim());
      const journal = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: copy }));
      assert.deepEqual(journal.entries.map(t => [t.method, t.undo, t.branch, t.branchAfter, t.moves.length]), [[GitNames.cloneMethod, UndoMode.None, null, "main", 0]]);
      await assert.rejects(writeAsync(GitNames.cloneMethod, { url: repository.folder, folder: copy }), failure(DesktopCode.Internal, FailureCode.Git));
      assert.equal(await writeAsync(GitNames.cloneMethod, { url: pathToFileURL(repository.folder).href, folder: path.join(repository.root, "quiet") }), null);
      assert.equal(supervisor.published.filter(t => t[0] === GitNames.cloneProgressEvent).length, progress.length);
    });

    it("cancels a running clone for the connection that started it with the same progress id, which removes what it made and answers Cancelled", async () => {
      const cancelAsync = (progress: string, connection: number): Promise<JsonValue> => {
        const handler = supervisor.methods.get(GitNames.cancelCloneMethod);
        assert.ok(!Object.isUndefined(handler));
        return handler.handleAsync(new RequestContext(ShellClients.mainProcess, { progress }, new AbortController().signal, connection, 2));
      };
      const url = pathToFileURL(repository.folder).href;
      const kept = path.join(repository.root, "kept");
      const cancelled = path.join(repository.root, "cancelled");

      const keeping = writeAsync(GitNames.cloneMethod, { url, folder: kept, progress: "c1" });
      assert.deepEqual(await Promise.all([cancelAsync("c2", 1), cancelAsync("c1", 3), cancelAsync("null", 1)]), [null, null, null]);
      assert.equal(await keeping, null);
      const quiet = writeAsync(GitNames.cloneMethod, { url, folder: path.join(repository.root, "quiet") });
      assert.equal(await cancelAsync("null", 1), null);
      assert.equal(await quiet, null);
      const cancelling = writeAsync(GitNames.cloneMethod, { url, folder: cancelled, progress: "c1" });
      assert.equal(await cancelAsync("c1", 1), null);

      await assert.rejects(cancelling, (error: unknown) => error instanceof MethodFailureException && error.failure.code === DesktopCode.Cancelled
        && error.failure.message === "The clone was cancelled.");
      await assert.rejects(stat(cancelled), { code: "ENOENT" });
      assert.equal((await repository.runGitAsync(["-C", kept, "rev-parse", "HEAD"])).trim(), (await repository.runGitAsync(["rev-parse", "HEAD"])).trim());
      await assert.rejects(cancelAsync("", 1), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    });

    it("reports a running clone as work named for its folder, and cancels it when the work is stopped or the part deactivates, removing what it made", async () => {
      const url = pathToFileURL(repository.folder).href;
      const stopped = path.join(repository.root, "stopped");
      const deactivated = path.join(repository.root, "deactivated");

      const stopping = writeAsync(GitNames.cloneMethod, { url, folder: stopped, progress: "c1" });
      await supervisor.workBeganAsync();
      const listed: readonly string[] = supervisor.work.descriptions;
      supervisor.work.cancelAll();
      await assert.rejects(stopping, (error: unknown) => error instanceof MethodFailureException && error.failure.code === DesktopCode.Cancelled
        && error.failure.message === "The change was stopped before it finished.");
      const ending = writeAsync(GitNames.cloneMethod, { url, folder: deactivated, progress: "c2" });
      await supervisor.workBeganAsync();
      await part.deactivateAsync();
      const left: readonly string[] = supervisor.work.descriptions;

      await assert.rejects(ending, (error: unknown) => error instanceof MethodFailureException && error.failure.code === DesktopCode.Cancelled);
      await assert.rejects(stat(stopped), { code: "ENOENT" });
      await assert.rejects(stat(deactivated), { code: "ENOENT" });
      await assert.rejects(writeAsync(GitNames.initMethod, { folder: path.join(repository.root, "late") }), failure(DesktopCode.Unavailable, FailureCode.Unavailable));
      assert.deepEqual([listed, left], [["Git: Cloning stopped"], []]);
    });

    it("starts a repository for a person's click, journals it as not undoable, and refuses a folder already inside one", async () => {
      const folder = path.join(repository.root, "fresh");
      await mkdir(folder);

      assert.equal(await writeAsync(GitNames.initMethod, { folder }), null);

      assert.equal((await repository.runGitAsync(["-C", folder, "rev-parse", "--show-toplevel"])).trim(), (await realpath(folder)).replaceAll("\\", "/"));
      const journal = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder }));
      assert.deepEqual(journal.entries.map(t => [t.method, t.undo, t.moves.length]), [[GitNames.initMethod, UndoMode.None, 0]]);
      await assert.rejects(writeAsync(GitNames.initMethod, { folder }), failure(DesktopCode.Internal, FailureCode.Git));
      await assert.rejects(writeAsync(GitNames.initMethod, { folder: repository.folder }), failure(DesktopCode.Internal, FailureCode.Git));
    });

    it("fetches and pulls for a person's click and answers null, refusing a moved status as Stale and a branch without an upstream before git runs", async () => {
      const remote = path.join(repository.root, "remote.git");

      await assert.rejects(writeAsync(GitNames.pullMethod, { folder: repository.folder, basedOn: "old" }), failure(DesktopCode.Conflict, FailureCode.Stale));
      await assert.rejects(writeAsync(GitNames.pullMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), failure(DesktopCode.Internal, FailureCode.Git));
      await assert.rejects(writeAsync(GitNames.fetchMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), failure(DesktopCode.Internal, FailureCode.Git));
      await repository.runGitAsync(["clone", "--bare", "--quiet", repository.folder, remote]);
      await repository.runGitAsync(["remote", "add", "origin", remote]);
      await repository.runGitAsync(["fetch", "--quiet", "origin"]);
      await repository.runGitAsync(["branch", "--quiet", "--set-upstream-to=origin/main"]);

      assert.equal(await writeAsync(GitNames.fetchMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);
      assert.equal(await writeAsync(GitNames.pullMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);
    });

    it("loads what a partial clone left out of one path's diff for a person's click and answers null, and the diff reads then", async () => {
      const partial = path.join(repository.root, "partial");
      for (const text of ["one\n", "two\n", "three\n"]) {
        await repository.writeAsync("a.txt", text);
        await repository.runGitAsync(["commit", "--quiet", "--all", "-m", "Change a"]);
      }
      await repository.runGitAsync(["config", "uploadpack.allowFilter", "true"]);
      await repository.runGitAsync(["config", "uploadpack.allowAnySHA1InWant", "true"]);
      await repository.runGitAsync(["clone", "--quiet", "--no-local", "--filter=blob:none", repository.folder, partial]);
      const [from, to] = (await repository.runGitAsync(["rev-parse", "HEAD~2", "HEAD~1"])).trim().split("\n");
      const query = { folder: partial, scope: { kind: DiffScopeKind.Range, from: from ?? "", to: to ?? "" }, path: "a.txt" };

      await assert.rejects(callAsync(GitNames.diffMethod, query), (error: unknown) => failure(DesktopCode.Unavailable, FailureCode.Unavailable)(error)
        && error instanceof MethodFailureException && error.failure.details?.["gitCode"] === GitCode.ContentMissing);
      assert.equal(await writeAsync(GitNames.loadDiffMethod, query), null);
      assert.deepEqual(GitDiff.fromJson(await callAsync(GitNames.diffMethod, query)).files.map(t => t.path), ["a.txt"]);
      await repository.runGitAsync(["-C", partial, "reset", "--quiet", "--soft", "HEAD~3"]);
      const id = (await repository.runGitAsync(["rev-parse", "HEAD~3:a.txt"])).trim();
      await repository.runGitAsync(["-C", partial, "update-index", "--cacheinfo", `100644,${id},a.txt`], "", { GIT_NO_LAZY_FETCH: "1" });
      const texts = { folder: partial, path: "a.txt", staged: true };
      const staged = { folder: partial, scope: { kind: DiffScopeKind.Staged }, path: "a.txt" };
      const remote = (await repository.runGitAsync(["-C", partial, "remote", "get-url", "origin"])).trim();
      await assert.rejects(callAsync(GitNames.fileTextsMethod, texts), MethodFailureException);
      await repository.runGitAsync(["-C", partial, "config", "core.sshCommand", "echo 'Something else went wrong at /srv/secret.' >&2; exit 255; :"]);
      await repository.runGitAsync(["-C", partial, "remote", "set-url", "origin", "git@example.invalid:team/repo.git"]);
      const failed = await failureOfAsync(writeAsync(GitNames.loadDiffMethod, staged));
      assert.equal(failed.message, "Git couldn't load this content from the repository's remote. Run git fetch in your terminal to see whether it reaches the remote, then try again.");
      const printed = await outputAsync(failed);
      assert.equal(printed?.command.line, "git cat-file");
      assert.match(printed.output, /^Something else went wrong at \/srv\/secret\.$/mv);
      await repository.runGitAsync(["-C", partial, "remote", "set-url", "origin", remote]);
      assert.equal(await writeAsync(GitNames.loadDiffMethod, staged), null);
      const read = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, texts));
      assert.equal(read.original, read.modified);
    });

    it("predicts a merge of a branch as a fast-forward, merges it for a person's click and answers null, then predicts it up to date", async () => {
      await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
      await repository.writeAsync("b.txt", "b\n");
      await repository.runGitAsync(["add", "b.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
      const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["switch", "--quiet", "main"]);

      assert.deepEqual(await callAsync(GitNames.predictMethod, { folder: repository.folder, id, action: "Merge" }), { outcome: "FastForward", paths: [] });
      assert.equal(await writeAsync(GitNames.mergeMethod, { folder: repository.folder, id, basedOn: await basedOnAsync() }), null);

      assert.equal((await repository.runGitAsync(["rev-parse", "HEAD"])).trim(), id);
      assert.deepEqual(await callAsync(GitNames.predictMethod, { folder: repository.folder, id, action: "Merge" }), { outcome: "UpToDate", paths: [] });
    });

    it("answers git.rebasePlan with the commits the current branch would replay onto a commit", async () => {
      const onto = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
      await repository.writeAsync("b.txt", "b\n");
      await repository.runGitAsync(["add", "b.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add b"]);
      const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

      assert.deepEqual(await callAsync(GitNames.rebasePlanMethod, { folder: repository.folder, onto }), {
        branch: "side", onto, base: onto, ontoAhead: 0, commits: [{ id, message: "Add b", fixupOf: null }], stacked: [], pushed: false
      });
      assert.deepEqual(await callAsync(GitNames.rebaseCheckMethod, { folder: repository.folder, onto, steps: [{ id, action: "Pick", message: null }] }), {
        steps: [{ outcome: await repository.hasGitAsync(new GitVersion(2, 45)) ? "Clean" : "Unavailable", paths: [] }]
      });
      await repository.runGitAsync(["switch", "--quiet", "main"]);
      await repository.writeAsync("c.txt", "c\n");
      await repository.runGitAsync(["add", "c.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add c"]);
      const main = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["switch", "--quiet", "side"]);

      assert.equal(await writeAsync(GitNames.rebaseMethod, {
        folder: repository.folder, onto: main, steps: [{ id, action: "Reword", message: "Add b, reworded" }], updateRefs: true, basedOn: await basedOnAsync()
      }), null);
      assert.equal(await repository.runGitAsync(["log", "--format=%s", "main~1..side"]), "Add b, reworded\nAdd c\n");
    });

    it("cherry-picks and reverts a commit for a person's click and answers null, refusing a moved status as Stale before git runs", async () => {
      await repository.writeAsync("a.txt", "changed\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Change a"]);
      const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

      await assert.rejects(writeAsync(GitNames.revertMethod, { folder: repository.folder, id, basedOn: "old" }), failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.equal(await writeAsync(GitNames.revertMethod, { folder: repository.folder, id, basedOn: await basedOnAsync() }), null);
      assert.equal(await writeAsync(GitNames.cherryPickMethod, { folder: repository.folder, id, basedOn: await basedOnAsync() }), null);

      assert.deepEqual((await repository.runGitAsync(["log", "-3", "--format=%s"])).trim().split("\n"), ["Change a", "Revert \"Change a\"", "Change a"]);
      assert.equal(await writeAsync(GitNames.createBranchAtMethod, { folder: repository.folder, name: "at-change", id, basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["rev-parse", "at-change"])).trim(), id);
      assert.equal(await writeAsync(GitNames.renameBranchMethod, { folder: repository.folder, name: "at-change", newName: "renamed", basedOn: await basedOnAsync() }), null);
      assert.equal(await writeAsync(GitNames.createTagMethod, { folder: repository.folder, name: "v1", id, basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["rev-parse", "v1"])).trim(), id);
      assert.equal(await writeAsync(GitNames.deleteTagMethod, { folder: repository.folder, name: "v1", basedOn: await basedOnAsync() }), null);
      assert.equal(await writeAsync(GitNames.deleteBranchMethod, { folder: repository.folder, name: "renamed", basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["for-each-ref", "--format=%(refname)", "refs/tags", "refs/heads/renamed"])).trim(), "");
      assert.equal(await writeAsync(GitNames.amendMethod, { folder: repository.folder, message: "Change a again", basedOn: await basedOnAsync() }),
        (await repository.runGitAsync(["rev-parse", "HEAD"])).trim());
      assert.deepEqual((await repository.runGitAsync(["log", "-2", "--format=%s"])).trim().split("\n"), ["Change a again", "Revert \"Change a\""]);
    });

    describe("a stage of what the list showed", () => {
      const stagedAsync = async (): Promise<string> => await repository.runGitAsync(["diff", "--cached", "--name-status"]);
      const moveAsync = async (): Promise<void> => {
        await rename(path.join(repository.folder, "a.txt"), path.join(repository.folder, "b.txt"));
        await repository.runGitAsync(["add", "--intent-to-add", "b.txt"]);
      };
      // Each choice of the changes: by name, by its folder and all of them.
      const stageAsync = async (basedOn: string, paths: readonly string[]): Promise<JsonValue> =>
        await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: [...paths], basedOn, ...paths.length === 0 ? { all: true } : {} });
      const refusesAsync = async (basedOn: string, paths: readonly string[]): Promise<void> => {
        await assert.rejects(stageAsync(basedOn, paths), failure(DesktopCode.Conflict, FailureCode.Stale), paths.join());
        assert.equal(await stagedAsync(), "");
      };

      it("refuses a folder by its name once a file took its place", async () => {
        await mkdir(path.join(repository.folder, "src"));
        await repository.writeAsync("src/one", "one\n");
        const basedOn = await basedOnAsync();
        await rm(path.join(repository.folder, "src"), { recursive: true });
        await repository.writeAsync("src", "not shown\n");

        for (const named of ["src", "./src/"])
          await refusesAsync(basedOn, [named]);
      });

      it("refuses a shown new file once a rename pairs it with a file the list didn't show, by its name, with others or with all", async () => {
        await repository.writeAsync("c.txt", "new\n");
        await writeFile(path.join(repository.folder, "b.txt"), await readFile(path.join(repository.folder, "a.txt")));
        const basedOn = await basedOnAsync();
        await rm(path.join(repository.folder, "b.txt"));
        await moveAsync();
        assert.deepEqual(GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder: repository.folder })).entries.map(t => [t.path, t.worktree, t.originalPath]),
          [["b.txt", FileState.Renamed, "a.txt"], ["c.txt", FileState.Untracked, null]]);

        for (const paths of [["b.txt"], ["a.txt"], ["c.txt", "b.txt"], ["."], []])
          await refusesAsync(basedOn, paths);
        await stageAsync(basedOn, ["c.txt"]);
        assert.match(await stagedAsync(), /^A\tc\.txt\n$/v);
      });

      it("takes both paths of a rename the list showed, while other files change", async () => {
        await moveAsync();
        const basedOn = await basedOnAsync();
        await repository.writeAsync("late.txt", "late\n");

        await stageAsync(basedOn, []);

        assert.equal(await stagedAsync(), "R100\ta.txt\tb.txt\n");
      });

      it("refuses a file by its name once only a folder of that name is left, or once it has no change any more, and a name that was never listed as Refused", async () => {
        await repository.writeAsync("late", "late\n");
        await repository.runGitAsync(["add", "late"]);
        await rm(path.join(repository.folder, "late"));
        await mkdir(path.join(repository.folder, "late"));
        await repository.writeAsync("late/one", "one\n");
        await repository.writeAsync("a.txt", "changed\n");
        const basedOn = await basedOnAsync();
        await repository.runGitAsync(["rm", "--quiet", "--cached", "late"]);
        await repository.writeAsync("a.txt", "a\n");

        for (const named of ["late", "a.txt", "./a.txt"])
          await refusesAsync(basedOn, [named]);
        await refusesAsync("unknown", ["late/one"]);
        await assert.rejects(stageAsync(basedOn, ["never.txt"]), failure(DesktopCode.InvalidParams, FailureCode.Refused));
        await stageAsync(basedOn, ["late/one"]);
        assert.equal(await stagedAsync(), "A\tlate/one\n");
      });

      // Windows allows no backslash in a file's name.
      it.skipIf(process.platform === "win32").each([["a file", "dir\\item", "dir/item", "dir\\item"], ["a folder", "dir\\sub/item", "dir/sub/item", "dir\\sub"]])(
        "stages and unstages %s whose name has a backslash only while it is listed, never another one with a slash there", async (_, literal, other, named) => {
          for (const file of [literal, other]) {
            await mkdir(path.dirname(path.join(repository.folder, file)), { recursive: true });
            await repository.writeAsync(file, "new\n");
          }
          const unstaged = await basedOnAsync();
          await rm(path.join(repository.folder, literal));
          await refusesAsync(unstaged, [named]);

          await repository.writeAsync(literal, "new\n");
          await repository.runGitAsync(["add", "."]);
          const staged = await basedOnAsync();
          await repository.runGitAsync(["rm", "--quiet", "--force", "--", literal]);
          await assert.rejects(writeAsync(GitNames.unstageMethod, { folder: repository.folder, paths: [named], basedOn: staged }), failure(DesktopCode.Conflict, FailureCode.Stale));
          assert.equal(await stagedAsync(), `A\t${other}\n`);
        });

      it("stages and unstages a file named with a backslash for a slash, while other files change", async () => {
        await mkdir(path.join(repository.folder, "dir"));
        await repository.writeAsync("dir/item", "new\n");
        const unstaged = await basedOnAsync();
        await repository.writeAsync("late.txt", "late\n");
        await stageAsync(unstaged, ["dir\\item"]);
        assert.equal(await stagedAsync(), "A\tdir/item\n");

        const staged = await basedOnAsync();
        await repository.writeAsync("late.txt", "later\n");
        await writeAsync(GitNames.unstageMethod, { folder: repository.folder, paths: ["dir\\item"], basedOn: staged });
        assert.equal(await stagedAsync(), "");
      });
    });

    it("stages and unstages chosen lines for a person's click and answers null, refusing a moved status as Stale before git runs", async () => {
      const hunksAsync = async (kind: DiffScopeKind): Promise<JsonValue> =>
        GitDiff.fromJson(await callAsync(GitNames.diffMethod, { folder: repository.folder, scope: { kind } })).files.flatMap(t => t.hunks.map(u => u.toJson()));
      await repository.writeAsync("a.txt", "changed" + String.fromCharCode(10) + "more" + String.fromCharCode(10));

      const old = { folder: repository.folder, path: "a.txt", lines: [1], hunks: [], basedOn: "old" };
      await assert.rejects(writeAsync(GitNames.stageLinesMethod, old), failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.equal(await writeAsync(GitNames.stageLinesMethod, {
        folder: repository.folder, path: "a.txt", lines: [0, 2], hunks: await hunksAsync(DiffScopeKind.Worktree), basedOn: await basedOnAsync()
      }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "MM a.txt" + String.fromCharCode(10));
      assert.equal(await writeAsync(GitNames.unstageLinesMethod, {
        folder: repository.folder, path: "a.txt", lines: [0, 1], hunks: await hunksAsync(DiffScopeKind.Staged), basedOn: await basedOnAsync()
      }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt" + String.fromCharCode(10));
    });

    it("stages and unstages one change in its place for a person's click and answers null, refusing a moved status as Stale before git runs", async () => {
      const change = {
        folder: repository.folder, path: "a.txt", originalStart: 1, originalEnd: 1, modifiedStart: 1, modifiedEnd: 2, original: "a\n", modified: "a\nmore\n"
      };
      await repository.writeAsync("a.txt", "a\nmore\n");

      await assert.rejects(writeAsync(GitNames.stageChangeMethod, { ...change, basedOn: "old" }), failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.equal(await writeAsync(GitNames.stageChangeMethod, { ...change, basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "M  a.txt\n");
      assert.equal(await writeAsync(GitNames.unstageChangeMethod, { ...change, basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt\n");
    });

    it("reads a conflict, checks for leftover markers, resolves it, continues and aborts for a person's click and answers null, refusing a moved status as Stale before git runs", async () => {
      await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
      await repository.writeAsync("a.txt", "side\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Side"]);
      await repository.runGitAsync(["switch", "--quiet", "main"]);
      await repository.writeAsync("a.txt", "main\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
      await repository.runGitAsync(["merge", "--quiet", "side"]).catch(() => "");

      const conflict = GitConflict.fromJson(await callAsync(GitNames.conflictMethod, { folder: repository.folder, path: "a.txt" }));
      assert.deepEqual([conflict.ours, conflict.theirs, conflict.oursLabel, conflict.theirsLabel], ["main\n", "side\n", "main", "side"]);
      const resolve = { folder: repository.folder, path: "a.txt", resolution: "Text", text: "both\n" };
      await assert.rejects(writeAsync(GitNames.resolveConflictMethod, { ...resolve, basedOn: "old" }), failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.equal(await writeAsync(GitNames.resolveConflictMethod, { ...resolve, basedOn: await basedOnAsync() }), null);
      assert.deepEqual(GitMarkerCheck.fromJson(await callAsync(GitNames.markerCheckMethod, { folder: repository.folder })).paths, []);
      assert.equal(await writeAsync(GitNames.continueOperationMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);
      assert.deepEqual([(await repository.runGitAsync(["log", "-1", "--format=%s"])).trim(), await repository.runGitAsync(["show", "HEAD:a.txt"])],
        ["Merge branch 'side'", "both\n"]);
      await repository.runGitAsync(["reset", "--quiet", "--hard", "HEAD~1"]);
      await repository.runGitAsync(["merge", "--quiet", "side"]).catch(() => "");
      await assert.rejects(writeAsync(GitNames.abortOperationMethod, { folder: repository.folder, basedOn: "old" }), failure(DesktopCode.Conflict, FailureCode.Stale));

      assert.equal(await writeAsync(GitNames.abortOperationMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "");
    });

    it("reads a changed file's two sides and saves its text for a person's click on any status, answering null and refusing a file changed since", async () => {
      await repository.writeAsync("a.txt", "changed\n");

      const texts = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, { folder: repository.folder, path: "a.txt", staged: false }));
      assert.deepEqual([texts.original, texts.modified, texts.binary], ["a\n", "changed\n", false]);
      assert.equal(await writeAsync(GitNames.saveFileMethod, { folder: repository.folder, path: "a.txt", text: "saved\n", expected: texts.modified, basedOn: "old" }),
        null);
      assert.equal(await readFile(path.join(repository.folder, "a.txt"), "utf8"), "saved\n");
      await assert.rejects(writeAsync(GitNames.saveFileMethod, { folder: repository.folder, path: "a.txt", text: "again\n", expected: texts.modified, basedOn: "old" }),
        failure(DesktopCode.Conflict, FailureCode.Stale));
      assert.equal(await readFile(path.join(repository.folder, "a.txt"), "utf8"), "saved\n");
    });

    it("reads, saves, stages and unstages nothing in the repository around a nested one that is gone, though both have the file, nor in another one put in its place", async () => {
      const folder = path.join(repository.folder, "nested");
      await repository.runGitAsync(["init", "--quiet", "nested"]);
      await writeFile(path.join(folder, "a.txt"), "a\n");
      await repository.runGitAsync(["-C", "nested", "add", "a.txt"]);
      await repository.runGitAsync(["-C", "nested", "commit", "--quiet", "-m", "Nested"]);
      for (const file of [path.join(folder, "a.txt"), path.join(repository.folder, "a.txt")])
        await writeFile(file, "changed\n");
      const { repository: id, modified } = GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, { folder, path: "a.txt", staged: false }));
      const nested = { folder, path: "a.txt", repository: id };
      await writeAsync(GitNames.saveFileMethod, { ...nested, text: "saved\n", expected: modified, basedOn: "any" });
      const inNested = await readFile(path.join(folder, "a.txt"), "utf8");

      await rename(path.join(folder, ".git"), path.join(repository.root, "gone"));
      const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, { folder }));
      const change = { ...nested, originalStart: 0, originalEnd: 1, modifiedStart: 0, modifiedEnd: 1, original: "a\n", modified: "changed\n", basedOn: status.fingerprint };
      const whole = { folder, paths: ["a.txt"], pathBytes: [""], repository: id, shown: { text: "changed\n", missing: false }, basedOn: status.fingerprint };
      const refusedAsync = async (call: Promise<JsonValue>): Promise<void> => await assert.rejects(call, failure(DesktopCode.InvalidParams, FailureCode.Refused));
      await refusedAsync(callAsync(GitNames.fileTextsMethod, { ...nested, staged: false }));
      await refusedAsync(writeAsync(GitNames.saveFileMethod, { ...nested, text: "lost\n", expected: "changed\n", basedOn: status.fingerprint }));
      await refusedAsync(writeAsync(GitNames.stageChangeMethod, change));
      await refusedAsync(writeAsync(GitNames.stageMethod, whole));
      const around = await repository.runGitAsync(["status", "--porcelain=v1", "--", "a.txt"]);
      await repository.runGitAsync(["add", "a.txt"]);
      const basedOn = await basedOnAsync();
      await refusedAsync(writeAsync(GitNames.unstageChangeMethod, { ...change, basedOn }));
      await refusedAsync(writeAsync(GitNames.unstageMethod, { ...whole, basedOn }));

      await repository.runGitAsync(["init", "--quiet", "nested"]);
      await refusedAsync(writeAsync(GitNames.saveFileMethod, { ...nested, text: "lost\n", expected: "saved\n", basedOn: "any" }));
      const inReplaced = await readFile(path.join(folder, "a.txt"), "utf8");

      assert.deepEqual([inNested, inReplaced, around, await repository.runGitAsync(["status", "--porcelain=v1", "--", "a.txt"]), await readFile(path.join(repository.folder, "a.txt"), "utf8")],
        ["saved\n", "saved\n", " M a.txt\n", "M  a.txt\n", "changed\n"]);
    });

    it("stages and unstages a whole file only as its diff showed it, whatever else changed, and never a folder that took its name", async () => {
      const shownAsync = async (method: string, file: string, text: string | null, missing: boolean = false): Promise<JsonValue> => await writeAsync(method, {
        folder: repository.folder, paths: [file], pathBytes: [""], shown: { ...Object.isNull(text) ? {} : { text }, missing }, basedOn: await basedOnAsync()
      });
      const stale = failure(DesktopCode.Conflict, FailureCode.Stale);
      const stagedAsync = async (): Promise<string> => await repository.runGitAsync(["diff", "--cached", "--name-status"]);
      await repository.writeAsync("a.txt", "second\n");
      await repository.writeAsync("new.txt", "other\n");

      await assert.rejects(shownAsync(GitNames.stageMethod, "a.txt", "first\n"), stale);
      await assert.rejects(shownAsync(GitNames.stageMethod, "a.txt", null), stale);
      await assert.rejects(shownAsync(GitNames.stageMethod, "a.txt", "", true), stale);
      const refused = await stagedAsync();
      await shownAsync(GitNames.stageMethod, "a.txt", "second\n");
      const staged = await stagedAsync();
      await assert.rejects(shownAsync(GitNames.unstageMethod, "a.txt", "first\n"), stale);
      const kept = await stagedAsync();
      await repository.writeAsync("a.txt", "third\n");
      await shownAsync(GitNames.unstageMethod, "a.txt", "second\n");
      const unstaged = await stagedAsync();

      await rm(path.join(repository.folder, "a.txt"));
      await mkdir(path.join(repository.folder, "a.txt"));
      await repository.writeAsync("a.txt/inner.txt", "third\n");
      await assert.rejects(shownAsync(GitNames.stageMethod, "a.txt", "third\n"), stale);
      await rm(path.join(repository.folder, "new.txt"));
      await mkdir(path.join(repository.folder, "new.txt"));
      await repository.writeAsync("new.txt/inner.txt", "other\n");
      await assert.rejects(shownAsync(GitNames.stageMethod, "new.txt", "other\n"), stale);
      const folders = await stagedAsync();

      await repository.writeAsync("image.bin", Buffer.from([0, 1]));
      await shownAsync(GitNames.stageMethod, "image.bin", null);

      assert.deepEqual([refused, staged, kept, unstaged, folders, await stagedAsync()], ["", "M\ta.txt\n", "M\ta.txt\n", "", "", "A\timage.bin\n"]);
    });

    it("stages and unstages an empty file and a deletion only as the one of them its diff showed, and a second mark at a text's start only while it is there", async () => {
      const shownAsync = async (method: string, file: string, shown: GitFileTexts): Promise<JsonValue> => await writeAsync(method, {
        folder: repository.folder, paths: [file], pathBytes: [""], basedOn: await basedOnAsync(), repository: shown.repository,
        shown: new GitShownFile(shown.modified, method === GitNames.unstageMethod ? shown.stagedMissing : shown.missing).toJson()
      });
      const readAsync = async (file: string, staged: boolean): Promise<GitFileTexts> =>
        GitFileTexts.fromJson(await callAsync(GitNames.fileTextsMethod, { folder: repository.folder, path: file, staged }));
      const stale = failure(DesktopCode.Conflict, FailureCode.Stale);
      const staged = async (): Promise<string> => await repository.runGitAsync(["diff", "--cached", "--name-status"]);
      const removeAsync = async (): Promise<unknown> => await repository.runGitAsync(["rm", "--quiet", "--cached", "--force", "a.txt"]);
      const emptyAsync = async (): Promise<unknown> => {
        await repository.writeAsync("a.txt", "");
        return await repository.runGitAsync(["add", "a.txt"]);
      };

      await removeAsync();
      const deleted = await readAsync("a.txt", true);
      await emptyAsync();
      const empty = await readAsync("a.txt", true);
      await assert.rejects(shownAsync(GitNames.unstageMethod, "a.txt", deleted), stale);
      const keptEmpty = await staged();
      await removeAsync();
      await assert.rejects(shownAsync(GitNames.unstageMethod, "a.txt", empty), stale);
      const keptDeleted = await staged();
      await shownAsync(GitNames.unstageMethod, "a.txt", deleted);
      const unstagedDeletion = await staged();
      await emptyAsync();
      await shownAsync(GitNames.unstageMethod, "a.txt", empty);
      assert.deepEqual([keptEmpty, keptDeleted, unstagedDeletion, await staged()], ["M\ta.txt\n", "D\ta.txt\n", "", ""]);

      await repository.writeAsync("m.txt", "\ufeff\ufefftext\n");
      const marked = await readAsync("m.txt", false);
      await repository.writeAsync("m.txt", "\ufefftext\n");
      await assert.rejects(shownAsync(GitNames.stageMethod, "m.txt", marked), stale);
      await repository.writeAsync("m.txt", "\ufeff\ufefftext\n");
      await shownAsync(GitNames.stageMethod, "m.txt", marked);
      const stagedMark = await readAsync("m.txt", true);
      await repository.writeAsync("m.txt", "\ufefftext\n");
      await repository.runGitAsync(["add", "m.txt"]);
      await assert.rejects(shownAsync(GitNames.unstageMethod, "m.txt", stagedMark), stale);
      await repository.writeAsync("m.txt", "\ufeff\ufefftext\n");
      await repository.runGitAsync(["add", "m.txt"]);
      const beforeMark = await staged();
      await shownAsync(GitNames.unstageMethod, "m.txt", stagedMark);

      assert.deepEqual([beforeMark, await staged()], ["A\tm.txt\n", ""]);
    });

    it("refuses a whole file as its diff showed it without its exact path, also once a folder took its name", async () => {
      await mkdir(path.join(repository.folder, "new.txt"));
      await repository.writeAsync("new.txt/inner.txt", "other\n");
      const params = { folder: repository.folder, paths: ["new.txt"], basedOn: await basedOnAsync() };

      for (const method of [GitNames.stageMethod, GitNames.unstageMethod])
        await assert.rejects(writeAsync(method, { ...params, shown: { missing: false } }), failure(DesktopCode.InvalidParams, FailureCode.Refused));

      assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status"]), "");
    });

    it("unstages a renamed file whole as its diff showed it", async () => {
      await stageRenameAsync();
      const renamed = (await repository.runGitAsync(["diff", "--cached", "--name-only"])).trim();
      const text = await repository.runGitAsync(["show", `:${renamed}`]);

      await writeAsync(GitNames.unstageMethod, { folder: repository.folder, paths: [renamed], pathBytes: [""], shown: { text, missing: false }, basedOn: await basedOnAsync() });

      assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only"]), "");
    });

    it("skips the commit a cherry-pick stopped at for a person's click and answers null, keeping HEAD", async () => {
      await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
      await repository.writeAsync("a.txt", "side\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Side"]);
      await repository.runGitAsync(["switch", "--quiet", "main"]);
      await repository.writeAsync("a.txt", "main\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
      await repository.runGitAsync(["cherry-pick", "side"]).catch(() => "");
      const head = await repository.runGitAsync(["rev-parse", "HEAD"]);

      assert.equal(await writeAsync(GitNames.skipOperationMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);
      assert.deepEqual([await repository.runGitAsync(["rev-parse", "HEAD"]), await repository.runGitAsync(["status", "--porcelain=v1"])], [head, ""]);
    });

    it("stages, discards, commits, creates and switches branches for a person's click, each on the status it is based on, and answers a discard's own journal entry", async () => {
      await repository.writeAsync("a.txt", "changed\n");
      const discarded = GitJournalEntry.fromJson(await writeAsync(GitNames.discardMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() }));
      assert.deepEqual([discarded.method, discarded], [GitNames.discardMethod, GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder })).entries.at(-1)]);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "");
      assert.ok(linesOf(context).some(t => /^Discard of 1 path: status \d+ ms, restore \d+ ms\.$/.test(t)));
      await repository.writeAsync("a.txt", "changed\n");
      assert.equal(await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "M  a.txt\n");
      assert.equal(await writeAsync(GitNames.unstageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt\n");
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      assert.equal(await writeAsync(GitNames.commitMethod, { folder: repository.folder, message: "Change a", basedOn: await basedOnAsync() }),
        (await repository.runGitAsync(["rev-parse", "HEAD"])).trim());
      assert.equal((await repository.runGitAsync(["log", "-1", "--format=%s"])).trim(), "Change a");
      assert.equal(await writeAsync(GitNames.createBranchMethod, { folder: repository.folder, name: "feature", basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["branch", "--show-current"])).trim(), "feature");
      assert.equal(await writeAsync(GitNames.switchBranchMethod, { folder: repository.folder, name: "main", basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["branch", "--show-current"])).trim(), "main");
    });

    it("journals a person's writes, undoes one by its entry, resets, and refuses undoing the first commit and a force push without an upstream", async () => {
      const first = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.writeAsync("a.txt", "changed\n");
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      await writeAsync(GitNames.commitMethod, { folder: repository.folder, message: "Change a", basedOn: await basedOnAsync() });
      const journal = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder }));
      const commit = journal.entries.find(t => t.method === GitNames.commitMethod);
      assert.ok(!Object.isUndefined(commit));
      assert.equal(journal.checkpoints, false);

      assert.equal(await writeAsync(GitNames.undoMethod, { folder: repository.folder, id: commit.id, basedOn: await basedOnAsync() }), null);
      assert.equal((await repository.runGitAsync(["rev-parse", "HEAD"])).trim(), first);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "M  a.txt\n");
      await writeAsync(GitNames.commitMethod, { folder: repository.folder, message: "Change a", basedOn: await basedOnAsync() });
      assert.equal(await writeAsync(GitNames.resetMethod, { folder: repository.folder, id: first, mode: "Mixed", basedOn: await basedOnAsync() }), null);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt\n");
      await assert.rejects(writeAsync(GitNames.undoCommitMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), failure(DesktopCode.InvalidParams, FailureCode.Refused));
      await assert.rejects(writeAsync(GitNames.forcePushMethod, { folder: repository.folder, expected: first, basedOn: await basedOnAsync() }),
        failure(DesktopCode.InvalidParams, FailureCode.Refused));
      assert.deepEqual(GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder })).entries.map(t => t.method),
        [GitNames.stageMethod, GitNames.undoMethod, GitNames.commitMethod, GitNames.resetMethod]);
    });

    const failureOfAsync = async (call: Promise<JsonValue>): Promise<GitFailure> => {
      const error: unknown = await call.then(() => null, (reason: unknown) => reason);
      assert.ok(error instanceof MethodFailureException);
      return GitFailure.fromJson(error.failure.details);
    };
    const outputAsync = async (failed: GitFailure): Promise<GitCommandOutput | null> => {
      const answer = await writeAsync(GitNames.commandOutputMethod, { id: failed.commandId });
      return Object.isNull(answer) ? null : GitCommandOutput.fromJson(answer);
    };

    it("tells a failed write in a plain sentence, and answers what git printed, cleaned, for that command alone and only to the app's main process", async () => {
      const hook = path.join(repository.gitFolder, "hooks", "pre-commit");
      await mkdir(path.dirname(hook), { recursive: true });
      await writeFile(hook, "#!/bin/sh\necho 'lint: https://person:made-up@host/r' >&2\necho 'password=made-up' >&2\nexit 1\n", { mode: 0o755 });
      await repository.writeAsync("a.txt", "changed\n");
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });

      const failed = await failureOfAsync(writeAsync(GitNames.commitMethod, { folder: repository.folder, message: "Change a", basedOn: await basedOnAsync() }));
      const log = GitCommandLog.fromJson(await callAsync(GitNames.commandLogMethod, { folder: repository.folder }));
      const printed = await outputAsync(failed);

      assert.equal(failed.message, "The commit failed. A hook in the repository may have refused it.");
      assert.deepEqual(log.commands.map(t => [t.line.split(" ").slice(0, 2).join(" "), t.hasOutput]), [["git update-index", false], ["git commit", true]]);
      assert.equal(log.commands[1]?.id, failed.commandId);
      assert.match(printed?.output ?? "", /^lint: https:\/\/host\/r\npassword=\(hidden\)$/mv);
      assert.ok(!JSON.stringify([failed.toJson(), log.toJson(), printed?.toJson()]).includes("made-up"));
      assert.equal(await writeAsync(GitNames.commandOutputMethod, { id: "gone" }), null);
      await assert.rejects(writeAsync(GitNames.commandOutputMethod, { id: failed.commandId }, "another"), (t: unknown) =>
        t instanceof MethodFailureException && t.failure.code === DesktopCode.Unauthorized);
    });

    it("logs each read that fails under an id of its own, and answers what git printed for each", async () => {
      const readAsync = async (): Promise<GitFailure> => await failureOfAsync(callAsync(GitNames.commitDetailMethod, { folder: repository.folder, id: "1".repeat(40) }));
      const [first, second] = [await readAsync(), await readAsync()];
      const log = GitCommandLog.fromJson(await callAsync(GitNames.commandLogMethod, { folder: repository.folder }));

      assert.deepEqual([first.message, log.commands.map(t => [t.id, t.line, t.hasOutput])],
        ["Git couldn't read the repository.", [[first.commandId, "git log", true], [second.commandId, "git log", true]]]);
      assert.notEqual(first.commandId, second.commandId);
      const printed = [await outputAsync(first), await outputAsync(second)];
      assert.deepEqual(printed.map(t => t?.command.id), [first.commandId, second.commandId]);
      assert.ok(printed.every(t => t?.output.startsWith("fatal: bad object")));
    });

    it("answers what git printed for a failed clone, whose folder is gone", async () => {
      const folder = path.join(repository.root, "copy");
      const failed = await failureOfAsync(writeAsync(GitNames.cloneMethod, { url: pathToFileURL(path.join(repository.root, "missing")).href, folder }));
      const printed = await outputAsync(failed);

      assert.match(printed?.command.line ?? "", /^git clone /v);
      assert.match(printed?.output ?? "", /^fatal: /mv);
      assert.deepEqual(GitCommandLog.fromJson(await callAsync(GitNames.commandLogMethod, { folder: repository.folder })).commands, []);
    });

    it("logs the git commands a person's writes run, without the module's own settings, and none of its reads", async () => {
      await repository.writeAsync("a.txt", "changed\n");
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      await writeAsync(GitNames.commitMethod, { folder: repository.folder, message: "Change a", basedOn: await basedOnAsync() });

      const log = GitCommandLog.fromJson(await callAsync(GitNames.commandLogMethod, { folder: repository.folder }));
      assert.deepEqual(log.commands.map(t => [t.line.split(" ").slice(0, 2).join(" "), t.exitCode]), [["git update-index", 0], ["git commit", 0]]);
      assert.ok(log.commands.every(t => !t.line.includes("core.fsmonitor")));
    });

    it("finds the checkpoints module's service for each discard and its undo, and says in the journal whether a discard can be undone", async () => {
      const checkpoints = new FakeCheckpoints();
      const names: string[] = [];
      context.answer("findService", <T extends object>(name: string, guard: (service: object) => service is T): T | null => {
        names.push(name);
        return guard(checkpoints) ? checkpoints : null;
      });
      checkpoints.onRestore = async () => await repository.writeAsync("a.txt", "changed\n");
      await repository.writeAsync("a.txt", "changed\n");

      await writeAsync(GitNames.discardMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      const journal = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder }));
      const discard = journal.entries.at(-1);
      assert.ok(!Object.isUndefined(discard));
      await writeAsync(GitNames.undoMethod, { folder: repository.folder, id: discard.id, basedOn: await basedOnAsync() });

      assert.deepEqual([journal.checkpoints, discard.undo, discard.paths], [true, UndoMode.Checkpoint, ["a.txt"]]);
      assert.deepEqual([names.every(t => t === "checkpoints.service"), checkpoints.captures.length, checkpoints.restores.length], [true, 1, 1]);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), " M a.txt\n");
    });

    it("takes no service without the checkpoints protocol's brand as the checkpoints module's, even one with its methods", async () => {
      const lookAlike = { captureAsync: () => null, previewRestoreAsync: () => null, restoreAsync: () => null };
      context.answer("findService", <T extends object>(_name: string, guard: (service: object) => service is T): T | null => guard(lookAlike) ? lookAlike : null);

      const journal = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder }));

      assert.equal(journal.checkpoints, false);
    });

    it("publishes a stage's progress to the window whose call gave a progress id, up to its total, and none for a call without one", async () => {
      const progressOf = (): readonly unknown[] => supervisor.published.filter(t => t[0] === GitNames.stageProgressEvent).map(t => {
        const progress = GitStageProgress.fromJson(t[3]);
        return [t[1], t[2], progress.progress, progress.total];
      });
      await repository.writeAsync("a.txt", "changed\n");
      await repository.writeAsync("b.txt", "new\n");
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      const withoutId = progressOf();

      assert.equal(await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["b.txt"], basedOn: await basedOnAsync(), progress: "s1" }), null);

      const last = supervisor.published.filter(t => t[0] === GitNames.stageProgressEvent).at(-1);
      assert.ok(!Object.isUndefined(last));
      assert.deepEqual([withoutId, new Set(progressOf().map(t => JSON.stringify(t))), GitStageProgress.fromJson(last[3]).done],
        [[], new Set([JSON.stringify([1, 2, "s1", 1])]), 1]);
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "M  a.txt\nA  b.txt\n");
    });

    it("stops a cancelled stage before its next run of git, keeping what git staged as one write that one undo reverses, and answers a cancel with none running", async () => {
      const cancelAsync = (progress: string): Promise<JsonValue> => {
        const handler = supervisor.methods.get(GitNames.cancelStageMethod);
        assert.ok(!Object.isUndefined(handler));
        return handler.handleAsync(new RequestContext(ShellClients.mainProcess, { progress }, new AbortController().signal, 1, 2));
      };
      const names = Array.from({ length: Resources.stageBatchPaths + 1 }, (_, i) => `n${String(i).padStart(5, "0")}.txt`);
      await Promise.all(names.map(t => repository.writeAsync(t, "new\n")));
      const idle = await cancelAsync("s1");
      const cancels: Promise<JsonValue>[] = [];
      supervisor.onPublish = name => {
        if (name === GitNames.stageProgressEvent && cancels.length === 0)
          cancels.push(cancelAsync("s1"));
      };
      const countOf = async (mark: string): Promise<number> =>
        (await repository.runGitAsync(["status", "--porcelain=v1", "--untracked-files=all"])).split("\n").filter(t => t.startsWith(mark)).length;

      const answer = await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: [], basedOn: await basedOnAsync(), all: true, progress: "s1" });
      const staged = [await countOf("A  "), await countOf("?? ")];
      const stage = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder })).entries.at(-1);
      assert.ok(!Object.isUndefined(stage));
      await writeAsync(GitNames.undoMethod, { folder: repository.folder, id: stage.id, basedOn: await basedOnAsync() });

      assert.deepEqual([idle, await Promise.all(cancels), answer, staged, stage.method, stage.undo], [null, [null], null, [Resources.stageBatchPaths, 1], GitNames.stageMethod, UndoMode.Index]);
      assert.deepEqual([await countOf("A  "), await countOf("?? ")], [0, names.length]);
    });

    it("cancels a running undo for the connection that started it with the same progress id only until it starts writing, publishing its progress then", async () => {
      const checkpoints = new FakeCheckpoints();
      context.answer("findService", <T extends object>(_name: string, guard: (service: object) => service is T): T | null => guard(checkpoints) ? checkpoints : null);
      const cancelAsync = (progress: string, connection: number): Promise<JsonValue> => {
        const handler = supervisor.methods.get(GitNames.cancelUndoMethod);
        assert.ok(!Object.isUndefined(handler));
        return handler.handleAsync(new RequestContext(ShellClients.mainProcess, { progress }, new AbortController().signal, connection, 2));
      };
      const progressOf = (): readonly unknown[] => supervisor.published.filter(t => t[0] === GitNames.undoProgressEvent).map(t => [t[1], t[2], GitUndoProgress.fromJson(t[3]).progress]);
      await repository.writeAsync("a.txt", "changed\n");
      await writeAsync(GitNames.discardMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });
      const discard = GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder })).entries.at(-1);
      assert.ok(!Object.isUndefined(discard));

      const previewing = Promise.withResolvers<void>();
      const previewHeld = Promise.withResolvers<void>();
      checkpoints.onPreview = async () => {
        previewing.resolve();
        await previewHeld.promise;
      };
      const cancelled = writeAsync(GitNames.undoMethod, { folder: repository.folder, id: discard.id, basedOn: await basedOnAsync(), progress: "u1" });
      await previewing.promise;
      assert.deepEqual(await Promise.all([cancelAsync("u1", 3), cancelAsync("u2", 1), cancelAsync("u1", 1)]), [null, null, null]);
      await assert.rejects(cancelled, (error: unknown) => error instanceof MethodFailureException && error.failure.code === DesktopCode.Cancelled
        && error.failure.message === "The undo was cancelled before it changed anything.");
      previewHeld.resolve();
      const afterCancel = [checkpoints.restores.length, await repository.runGitAsync(["status", "--porcelain=v1"]), progressOf()];

      checkpoints.onPreview = () => Promise.resolve();
      const restoring = Promise.withResolvers<void>();
      const restoreHeld = Promise.withResolvers<void>();
      checkpoints.onRestore = async () => {
        restoring.resolve();
        await restoreHeld.promise;
        await repository.writeAsync("a.txt", "changed\n");
      };
      const undone = writeAsync(GitNames.undoMethod, { folder: repository.folder, id: discard.id, basedOn: await basedOnAsync(), progress: "u1" });
      await restoring.promise;
      const whileRestoring = [await cancelAsync("u1", 1), progressOf()];
      restoreHeld.resolve();

      assert.equal(await undone, null);
      assert.deepEqual([afterCancel, whileRestoring], [[0, "", []], [null, [[1, 2, "u1"]]]]);
      assert.deepEqual([checkpoints.restores.length, await repository.runGitAsync(["status", "--porcelain=v1"]), progressOf()], [1, " M a.txt\n", [[1, 2, "u1"]]]);
      assert.deepEqual(GitJournal.fromJson(await callAsync(GitNames.journalMethod, { folder: repository.folder })).entries.map(t => t.method), [GitNames.undoMethod]);
    });

    it("tells the change monitor when a person's write starts and ends, and gives it each git.status read's fingerprint", async () => {
      const calls: string[] = [];
      const spies = (["notifyWriting", "notifyWritten", "observe"] as const).map(name => {
        const original = ChangeMonitor.prototype[name];
        return vi.spyOn(ChangeMonitor.prototype, name).mockImplementation(function (this: ChangeMonitor, ...values: unknown[]) {
          calls.push(name);
          return (original as (...values: unknown[]) => void).apply(this, values);
        });
      });
      onTestFinished(() => spies.forEach(t => t.mockRestore()));
      await repository.writeAsync("a.txt", "changed\n");

      const status = await callAsync(GitNames.statusMethod, { folder: repository.folder });
      await writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn: await basedOnAsync() });

      assert.ok(Object.isObject(status));
      assert.deepEqual(calls, ["observe", "observe", "notifyWriting", "notifyWritten"]);
    });

    it("pushes the current branch to its upstream for a person's click", async () => {
      const remote = path.join(repository.root, "remote.git");
      await repository.runGitAsync(["clone", "--quiet", "--bare", repository.folder, remote]);
      await repository.runGitAsync(["remote", "add", "origin", remote]);
      await repository.runGitAsync(["fetch", "--quiet", "origin"]);
      await repository.runGitAsync(["branch", "--quiet", "--set-upstream-to=origin/main"]);
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Ahead"]);

      assert.equal(await writeAsync(GitNames.pushMethod, { folder: repository.folder, basedOn: await basedOnAsync() }), null);

      assert.equal((await repository.runGitAsync(["-C", remote, "log", "-1", "--format=%s"])).trim(), "Ahead");
    });

    it("answers git.pushDestination with a mark that git.push refuses once the remote's push address changed", async () => {
      const remote = path.join(repository.root, "remote.git");
      const other = path.join(repository.root, "other.git");
      await repository.runGitAsync(["clone", "--quiet", "--bare", repository.folder, remote]);
      await repository.runGitAsync(["clone", "--quiet", "--bare", repository.folder, other]);
      await repository.runGitAsync(["remote", "add", "origin", remote]);
      await repository.runGitAsync(["fetch", "--quiet", "origin"]);
      await repository.runGitAsync(["branch", "--quiet", "--set-upstream-to=origin/main"]);
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Ahead"]);
      const readAsync = async (): Promise<string> =>
        GitPushDestination.fromJson(await callAsync(GitNames.pushDestinationMethod, { folder: repository.folder, remote: "origin" })).id;
      const subjectAsync = async (folder: string): Promise<string> => (await repository.runGitAsync(["-C", folder, "log", "-1", "--format=%s"])).trim();
      const before = await subjectAsync(other);
      const destination = await readAsync();
      await repository.runGitAsync(["remote", "set-url", "--push", "origin", other]);
      const moved = await readAsync();

      await assert.rejects(writeAsync(GitNames.pushMethod, { folder: repository.folder, basedOn: await basedOnAsync(), destination }), (error: unknown) =>
        error instanceof MethodFailureException && error.failure.message.startsWith("The address this repository pushes to changed"));
      const refused = [await subjectAsync(remote), await subjectAsync(other)];
      await writeAsync(GitNames.pushMethod, { folder: repository.folder, basedOn: await basedOnAsync(), destination: moved });

      assert.notEqual(moved, destination);
      assert.deepEqual([refused, await subjectAsync(remote), await subjectAsync(other)], [[before, before], before, "Ahead"]);
    });

    it("stashes the folder's changes with their message for a person's click", async () => {
      await repository.writeAsync("a.txt", "changed\n");

      assert.equal(await writeAsync(GitNames.stashMethod, { folder: repository.folder, message: "Lanes", includeUntracked: false, basedOn: await basedOnAsync() }), null);

      assert.deepEqual([await repository.runGitAsync(["status", "--porcelain=v1"]), (await repository.runGitAsync(["stash", "list", "--format=%s"])).trim()], ["", "On main: Lanes"]);
    });

    it("applies, drops and pops a stash named by its commit for a person's click", async () => {
      await repository.writeAsync("a.txt", "first\n");
      await repository.runGitAsync(["stash", "push", "--quiet", "--message", "First"]);
      const first = (await repository.runGitAsync(["rev-parse", "refs/stash"])).trim();
      await repository.writeAsync("a.txt", "second\n");
      await repository.runGitAsync(["stash", "push", "--quiet", "--message", "Second"]);
      const second = (await repository.runGitAsync(["rev-parse", "refs/stash"])).trim();
      const stashes = async (): Promise<string> => (await repository.runGitAsync(["stash", "list", "--format=%s"])).trim();

      assert.equal(await writeAsync(GitNames.stashApplyMethod, { folder: repository.folder, id: first, basedOn: await basedOnAsync() }), null);
      const applied = [await repository.runGitAsync(["status", "--porcelain=v1"]), await stashes()];
      await repository.runGitAsync(["checkout", "--quiet", "--", "a.txt"]);
      assert.equal(await writeAsync(GitNames.stashDropMethod, { folder: repository.folder, id: first, basedOn: await basedOnAsync() }), null);
      const dropped = await stashes();
      assert.equal(await writeAsync(GitNames.stashPopMethod, { folder: repository.folder, id: second, basedOn: await basedOnAsync() }), null);

      assert.deepEqual([applied, dropped, await repository.runGitAsync(["status", "--porcelain=v1"]), await stashes()],
        [[" M a.txt\n", "On main: Second\nOn main: First"], "On main: Second", " M a.txt\n", ""]);
    });

    it("refuses a write once what it replaces moved, and refuses parameters before anything runs", async () => {
      const basedOn = await basedOnAsync();
      await repository.writeAsync("a.txt", "staged\n");
      await repository.runGitAsync(["add", "a.txt"]);
      await repository.writeAsync("a.txt", "changed\n");

      await assert.rejects(writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: ["a.txt"], basedOn }), failure(DesktopCode.Conflict, FailureCode.Stale));
      await assert.rejects(writeAsync(GitNames.stageMethod, { folder: repository.folder, paths: [], basedOn }), failure(DesktopCode.InvalidParams, FailureCode.Refused));
      assert.equal(await repository.runGitAsync(["status", "--porcelain=v1"]), "MM a.txt\n");
    });
  });
});
