/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import {
  type IPermissionRequest,
  PermissionDecision,
  PermissionOption,
  PermissionOutcome,
  ToolCall,
  ToolRisk
} from "@noldova/desktop.runtime";
import { FailureCode, GitCode, GitNames, GitRefMove, type GitStatus, UndoMode, UntrustedSource } from "@noldova/git.protocol";

import { WriteComparison } from "../../src/enums/write-comparison.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { NothingStagedException } from "../../src/exceptions/nothing-staged.exception.ts";
import { ProgramTimedOutException } from "../../src/exceptions/program-timed-out.exception.ts";
import { RepositoryMovedException } from "../../src/exceptions/repository-moved.exception.ts";
import { RequestDeniedException } from "../../src/exceptions/request-denied.exception.ts";
import { RequestExpiredException } from "../../src/exceptions/request-expired.exception.ts";
import { RequestMovedException } from "../../src/exceptions/request-moved.exception.ts";
import { RequestWithdrawnException } from "../../src/exceptions/request-withdrawn.exception.ts";
import { RestoreRunningException } from "../../src/exceptions/restore-running.exception.ts";
import { StatusMovedException } from "../../src/exceptions/status-moved.exception.ts";
import { UndoSettingsKeptException } from "../../src/exceptions/undo-settings-kept.exception.ts";
import { WriteOutcomeUnknownException } from "../../src/exceptions/write-outcome-unknown.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import type { INewRepositoryWrite } from "../../src/interfaces/i-new-repository-write.ts";
import type { RefSnapshot } from "../../src/models/ref-snapshot.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryIdentity } from "../../src/services/repository-identity.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { WriteGuard } from "../../src/services/write-guard.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

class RecordingWrite implements IGitWrite {
  public readonly method: string = GitNames.commitMethod;
  public undo: UndoMode = UndoMode.Refs;
  public refusal: Error | null = null;
  public failure: unknown = null;
  public readonly requests: (IPermissionRequest | null)[];
  public readonly asked: GitStatus[] = [];
  public readonly ran: GitStatus[] = [];
  public onRun: () => Promise<void> = () => Promise.resolve();
  public onPrepare: () => Promise<void> = () => Promise.resolve();
  public hasWritten: boolean = false;
  public isVouchable: boolean = false;
  public readonly comparison: WriteComparison = WriteComparison.Index;

  public constructor(...requests: (IPermissionRequest | null)[]) {
    this.requests = requests;
  }

  public refuse(): void {
    if (!Object.isNull(this.refusal))
      throw this.refusal;
  }

  public requestAsync(_folders: RepositoryFolders, status: GitStatus): Promise<IPermissionRequest | null> {
    this.asked.push(status);
    return Promise.resolve(this.requests[Math.min(this.asked.length, this.requests.length) - 1] ?? null);
  }

  public prepareAsync(): Promise<void> {
    return this.onPrepare();
  }

  public async runAsync(_folders: RepositoryFolders, status: GitStatus): Promise<void> {
    await WriteGuard.requireAsync();
    this.ran.push(status);
    await this.onRun();
    if (!Object.isNull(this.failure))
      throw this.failure;
  }
}

class FailingAfterReader extends RefSnapshotReader {
  private reads: number = 0;
  public failure: Error = new Error("unread");

  public override async readAsync(folders: RepositoryFolders, withIndex: boolean, signal?: AbortSignal): Promise<RefSnapshot> {
    this.reads += 1;
    if (this.reads > 1)
      throw this.failure;
    return super.readAsync(folders, withIndex, signal);
  }
}

class RecordingNewWrite implements INewRepositoryWrite {
  public readonly method: string = GitNames.initMethod;
  public readonly folder: string;
  public ran: number = 0;

  public constructor(folder: string) {
    this.folder = folder;
  }

  public async runAsync(): Promise<void> {
    this.ran += 1;
    await Promise.resolve();
  }
}

class RefusingReader extends RefSnapshotReader {
  public failure: Error = new Error("unread");

  public override async readAsync(): Promise<RefSnapshot> {
    await Promise.resolve();
    throw this.failure;
  }
}

class UnansweredCase {
  public readonly decision: PermissionDecision;
  public readonly code: FailureCode;
  public readonly type: abstract new (...args: never[]) => GitFailureException;

  public constructor(decision: PermissionDecision, code: FailureCode, type: abstract new (...args: never[]) => GitFailureException) {
    this.decision = decision;
    this.code = code;
    this.type = type;
  }
}

class RunnerCalls {
  private readonly statuses: StatusReader;
  private readonly folders: RepositoryFolders;
  private readonly shown: IPermissionRequest[];

  public constructor(statuses: StatusReader, folders: RepositoryFolders, shown: IPermissionRequest[]) {
    this.statuses = statuses;
    this.folders = folders;
    this.shown = shown;
  }

  public request(subject: string): IPermissionRequest {
    return {
      action: "git.switchBranch",
      subject,
      title: "Switch from main to next",
      details: [],
      risk: ToolRisk.Medium,
      options: [PermissionOption.AllowOnce, PermissionOption.Deny]
    };
  }

  public async basedOnAsync(): Promise<string> {
    return (await this.statuses.readAsync(this.folders)).fingerprint;
  }

  public callOf(decision: PermissionDecision, onAsk: () => Promise<void> = () => Promise.resolve()): ToolCall {
    return new ToolCall("session-1", "conversation-1", {}, {}, Date.now() + 60_000, new AbortController().signal, {
      requestAsync: async t => {
        this.shown.push(t);
        await onAsk();
        return new PermissionOutcome(decision);
      }
    });
  }

  public async rejectsAsync(type: abstract new (...args: never[]) => GitFailureException, running: Promise<void>, code: FailureCode,
    gitCode: GitCode | null = null): Promise<void> {
    await assert.rejects(running, (error: unknown) => error instanceof type && error.code === code && error.gitCode === gitCode);
  }
}

describe("WriteRunner", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let statuses: StatusReader;
  let folders: RepositoryFolders;
  let writing: string[];
  let written: string[];
  let writes: WriteRunner;
  let runner: ProgramRunner;
  let journal: Journal;
  let shown: IPermissionRequest[];
  let calls: RunnerCalls;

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
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    statuses = new StatusReader(runner, AppDatabases.none);
    folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    writing = [];
    written = [];
    journal = new Journal();
    writes = new WriteRunner(statuses, new RefSnapshotReader(runner, supervisor.context), journal, t => writing.push(t), t => written.push(t), () => false, WriteWorks.unreported());
    shown = [];
    calls = new RunnerCalls(statuses, folders, shown);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("runs a person's write on the status it is based on without asking, telling the repository is being written and then was written", async () => {
    const write = new RecordingWrite(calls.request("asked"));
    const basedOn = await calls.basedOnAsync();

    await writes.runAsync(folders, basedOn, write, null);

    assert.deepEqual(write.ran.map(t => t.fingerprint), [basedOn]);
    assert.equal(write.asked.length, 0);
    assert.deepEqual([writing, written], [[folders.top], [folders.top]]);
  });

  test("runs a write bound to a repository while it is that one, and refuses it right before it runs once the repository is gone or another is in its place", async () => {
    const [bound, gone, replaced] = [new RecordingWrite(), new RecordingWrite(), new RecordingWrite()];
    const identity = await RepositoryIdentity.ofAsync(folders);
    const runAsync = async (write: RecordingWrite): Promise<void> => await writes.runAsync(folders, await calls.basedOnAsync(), write, null, undefined, undefined, () => RepositoryIdentity.requireAsync(folders, identity));
    const away = path.join(repository.root, "away");
    gone.onPrepare = () => rename(folders.gitFolder, away);
    replaced.onPrepare = async () => {
      await rename(folders.gitFolder, `${away}-again`);
      await mkdir(folders.gitFolder);
    };

    await runAsync(bound);
    await calls.rejectsAsync(RepositoryMovedException, runAsync(gone), FailureCode.Refused);
    await rename(away, folders.gitFolder);
    await calls.rejectsAsync(RepositoryMovedException, runAsync(replaced), FailureCode.Refused);

    assert.deepEqual([bound, gone, replaced].map(t => t.ran.length), [1, 0, 0]);
  });

  test("runs a write and records it without an undo of the index when the snapshot before or after it can't make its hooks folder or its copy of the index", async () => {
    const file = path.join(repository.root, "file");
    await writeFile(file, "");
    for (const [failing, name, reads] of [[1, "first.txt", 3], [2, "second.txt", 4], [3, "third.txt", 3], [4, "fourth.txt", 4]] as const) {
      let folderReads = 0;
      const context = { getWorkFolderAsync: async () => ++folderReads === failing ? path.join(file, "work") : await supervisor.context.getWorkFolderAsync() };
      const recorded = new Journal();
      const staging = new WriteRunner(statuses, new RefSnapshotReader(runner, context), recorded, () => {}, () => {}, () => false, WriteWorks.unreported());
      const stage = new RecordingWrite(null);
      stage.undo = UndoMode.Index;
      stage.onRun = async () => { await repository.runGitAsync(["add", name]); };
      await repository.writeAsync(name, "staged\n");

      await staging.runAsync(folders, (await statuses.readAsync(folders)).fingerprint, stage, null);

      assert.equal(folderReads, reads);
      assert.equal((await repository.runGitAsync(["ls-files", "--", name])).trim(), name);
      assert.deepEqual(recorded.read(folders.commonGitFolder).entries.map(t => [t.undo, t.indexBefore, t.indexAfter]), [[UndoMode.None, null, null]]);
    }
  });

  test("runs a vouchable write on the status the monitor vouches for, without reading the status again, and reads when it vouches for none", async () => {
    const basedOn = await calls.basedOnAsync();
    const vouched = await statuses.readUncountedAsync(folders);
    const vouches: string[] = [];
    let answer: GitStatus | null = vouched;
    const vouching = new WriteRunner(statuses, new RefSnapshotReader(runner, supervisor.context), journal, () => undefined, () => undefined, () => false, WriteWorks.unreported(),
      (top, based) => {
        vouches.push(`${top} ${based}`);
        return Promise.resolve(answer);
      });
    const write = new RecordingWrite();
    write.isVouchable = true;
    const before = supervisor.requests.filter(t => t.arguments.includes("status")).length;

    await vouching.runAsync(folders, basedOn, write, null);
    const read = supervisor.requests.filter(t => t.arguments.includes("status")).length - before;
    answer = null;
    await vouching.runAsync(folders, basedOn, write, null);

    assert.deepEqual([write.ran[0] === vouched, read, write.ran[1] === vouched, write.ran[1]?.fingerprint, vouches],
      [true, 0, false, basedOn, [`${folders.top} ${basedOn}`, `${folders.top} ${basedOn}`]]);
  });

  test("never asks the monitor for a write that isn't vouchable, nor for an agent's ask before the write's turn", async () => {
    const basedOn = await calls.basedOnAsync();
    const vouches: string[] = [];
    const vouching = new WriteRunner(statuses, new RefSnapshotReader(runner, supervisor.context), journal, () => undefined, () => undefined, () => false, WriteWorks.unreported(),
      (_top, based) => {
        vouches.push(based);
        return Promise.resolve(null);
      });
    const plain = new RecordingWrite();
    const vouchable = new RecordingWrite(calls.request("asked"));
    vouchable.isVouchable = true;

    await vouching.runAsync(folders, basedOn, plain, null);
    await vouching.runAsync(folders, basedOn, vouchable, calls.callOf(PermissionDecision.AllowedOnce));

    assert.deepEqual([plain.ran.length, vouchable.asked.length, vouchable.ran.length, vouches], [1, 2, 1, [basedOn]]);
  });

  test("refuses a status that moved since the write was based on it, before anything asks or runs", async () => {
    const write = new RecordingWrite(calls.request("asked"));
    const basedOn = await calls.basedOnAsync();
    await repository.writeAsync("a.txt", "changed\n");

    await calls.rejectsAsync(StatusMovedException, writes.runAsync(folders, basedOn, write, calls.callOf(PermissionDecision.AllowedOnce)), FailureCode.Stale);
    await calls.rejectsAsync(StatusMovedException, writes.runAsync(folders, basedOn, write, null), FailureCode.Stale);

    assert.deepEqual([write.asked.length, write.ran.length, shown.length, writing.length, written.length], [0, 0, 0, 0, 0]);
  });

  test("lets the write refuse the status before anything asks or runs", async () => {
    const write = new RecordingWrite(calls.request("asked"));
    write.refusal = new NothingStagedException();

    await calls.rejectsAsync(NothingStagedException, writes.runAsync(folders, await calls.basedOnAsync(), write, calls.callOf(PermissionDecision.AllowedOnce)),
      FailureCode.Git, GitCode.NothingToCommit);

    assert.deepEqual([write.asked.length, write.ran.length, shown.length], [0, 0, 0]);
  });

  test("asks an agent's call the write's request, then reads the status and the request again and runs once both are unchanged", async () => {
    const write = new RecordingWrite(calls.request("asked"));
    const basedOn = await calls.basedOnAsync();

    await writes.runAsync(folders, basedOn, write, calls.callOf(PermissionDecision.AllowedAlways));

    assert.deepEqual(shown, [calls.request("asked")]);
    assert.deepEqual(write.asked.map(t => t.fingerprint), [basedOn, basedOn]);
    assert.deepEqual(write.ran.map(t => t.fingerprint), [basedOn]);
    assert.deepEqual(written, [folders.top]);
  });

  test("marks an agent's point of no return just before the write runs, whether it asked or not, and never for a write that ran nothing", async () => {
    const marked: boolean[] = [];
    for (const write of [new RecordingWrite(calls.request("asked")), new RecordingWrite(null)]) {
      const call = calls.callOf(PermissionDecision.AllowedOnce);
      write.onRun = () => {
        marked.push(call.hasMarkedSending);
        return Promise.resolve();
      };
      await writes.runAsync(folders, await calls.basedOnAsync(), write, call);
    }
    const moved = new RecordingWrite(calls.request("asked"), calls.request("moved"));
    const call = calls.callOf(PermissionDecision.AllowedOnce);
    await calls.rejectsAsync(RequestMovedException, writes.runAsync(folders, await calls.basedOnAsync(), moved, call), FailureCode.Stale);

    assert.deepEqual([...marked, call.hasMarkedSending, moved.ran.length], [true, true, false, 0]);
  });

  test("never asks an agent's call for a write that has no request", async () => {
    const write = new RecordingWrite(null);

    await writes.runAsync(folders, await calls.basedOnAsync(), write, calls.callOf(PermissionDecision.Denied));

    assert.equal(shown.length, 0);
    assert.equal(write.ran.length, 1);
  });

  test("runs nothing for an agent's call whose write came to need an ask while it waited, and still runs a person's", async () => {
    const basedOn = await calls.basedOnAsync();
    const agents = new RecordingWrite(null, calls.request("a hook was added"));
    const persons = new RecordingWrite(null, calls.request("a hook was added"));

    await assert.rejects(writes.runAsync(folders, basedOn, agents, calls.callOf(PermissionDecision.AllowedOnce)),
      (error: unknown) => error instanceof RequestMovedException && error.code === FailureCode.Stale && error.message.includes("What the request showed changed"));
    await writes.runAsync(folders, basedOn, persons, null);

    assert.deepEqual([shown.length, agents.asked.length, agents.ran.length, persons.ran.length], [0, 2, 0, 1]);
  });

  test("runs nothing when the person denies, doesn't answer, or the call is withdrawn", async () => {
    const basedOn = await calls.basedOnAsync();
    const cases: UnansweredCase[] = [
      new UnansweredCase(PermissionDecision.Denied, FailureCode.Denied, RequestDeniedException),
      new UnansweredCase(PermissionDecision.DeniedAlways, FailureCode.Denied, RequestDeniedException),
      new UnansweredCase(PermissionDecision.Expired, FailureCode.Expired, RequestExpiredException),
      new UnansweredCase(PermissionDecision.Withdrawn, FailureCode.Withdrawn, RequestWithdrawnException)
    ];
    for (const { decision, code, type } of cases) {
      const write = new RecordingWrite(calls.request("asked"));
      await calls.rejectsAsync(type, writes.runAsync(folders, basedOn, write, calls.callOf(decision)), code);
      assert.equal(write.ran.length, 0, decision);
    }
    assert.equal(written.length, 0);
  });

  test("runs nothing when the repository changes while the person answers", async () => {
    const write = new RecordingWrite(calls.request("asked"));
    const call = calls.callOf(PermissionDecision.AllowedOnce, () => repository.writeAsync("a.txt", "changed\n"));

    await calls.rejectsAsync(StatusMovedException, writes.runAsync(folders, await calls.basedOnAsync(), write, call), FailureCode.Stale);

    assert.equal(write.ran.length, 0);
  });

  test("runs nothing when what the request would show changed after the person allowed it", async () => {
    const write = new RecordingWrite(calls.request("asked"), calls.request("changed"));

    await assert.rejects(writes.runAsync(folders, await calls.basedOnAsync(), write, calls.callOf(PermissionDecision.AllowedOnce)),
      (error: unknown) => error instanceof RequestMovedException && error.code === FailureCode.Stale && error.message.includes("What the request showed changed"));

    assert.equal(write.ran.length, 0);
  });

  test("tells a write cancelled or out of time after it started as OutcomeUnknown, and passes on any other failure", async () => {
    const basedOn = await calls.basedOnAsync();
    const timedOut = new RecordingWrite();
    timedOut.failure = new ProgramTimedOutException("git", 1_000);
    await calls.rejectsAsync(WriteOutcomeUnknownException, writes.runAsync(folders, basedOn, timedOut, null), FailureCode.Git, GitCode.OutcomeUnknown);

    const cancel = new AbortController();
    const cancelled = new RecordingWrite();
    cancelled.onRun = () => Promise.resolve(cancel.abort());
    cancelled.failure = new Error("stopped");
    await calls.rejectsAsync(WriteOutcomeUnknownException, writes.runAsync(folders, basedOn, cancelled, null, cancel.signal), FailureCode.Git, GitCode.OutcomeUnknown);

    const failing = new RecordingWrite();
    failing.failure = new GitFailedException("add", { text: "failed\n", source: UntrustedSource.Repository });
    await calls.rejectsAsync(GitFailedException, writes.runAsync(folders, basedOn, failing, null), FailureCode.Unavailable);

    assert.deepEqual(written, [folders.top, folders.top, folders.top]);
    assert.deepEqual(journal.read(folders.commonGitFolder).entries, []);
  });

  test("records each write it ran with the refs it moved, and an index write with the index's trees before and after", async () => {
    const before = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const commit = new RecordingWrite();
    commit.onRun = async () => {
      await repository.writeAsync("c.txt", "c\n");
      await repository.runGitAsync(["add", "c.txt"]);
      await repository.runGitAsync(["commit", "--quiet", "-m", "Add c"]);
    };
    await writes.runAsync(folders, await calls.basedOnAsync(), commit, null);
    const after = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const stage = new RecordingWrite();
    stage.undo = UndoMode.Index;
    stage.onRun = async () => {
      await repository.writeAsync("d.txt", "d\n");
      await repository.runGitAsync(["add", "d.txt"]);
    };
    const treeBefore = (await repository.runGitAsync(["write-tree"])).trim();
    await writes.runAsync(folders, await calls.basedOnAsync(), stage, null);

    const [committed, staged] = journal.read(folders.commonGitFolder).entries;
    assert.deepEqual([committed?.method, committed?.branch, committed?.branchAfter, committed?.moves, committed?.undo, committed?.indexBefore],
      [GitNames.commitMethod, "main", "main", [new GitRefMove("refs/heads/main", before, after)], UndoMode.Refs, null]);
    assert.deepEqual([staged?.moves, staged?.undo, staged?.indexBefore, staged?.indexAfter],
      [[], UndoMode.Index, treeBefore, (await repository.runGitAsync(["write-tree"])).trim()]);
  });

  test("records a write that changed the repository and then failed for the settings it kept, and passes the failure on", async () => {
    const before = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const kept = new RecordingWrite();
    kept.undo = UndoMode.None;
    kept.onRun = async () => {
      await repository.runGitAsync(["branch", "kept"]);
    };
    kept.failure = new UndoSettingsKeptException(["kept"], { text: "error: could not lock config file", source: UntrustedSource.Repository });

    await calls.rejectsAsync(UndoSettingsKeptException, writes.runAsync(folders, await calls.basedOnAsync(), kept, null), FailureCode.Unavailable);

    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => [t.method, t.undo, t.moves]), [[GitNames.commitMethod, UndoMode.None, [new GitRefMove("refs/heads/kept", null, before)]]]);
  });

  test("records a write that failed after it changed the repository, as one entry an undo reverses, and passes the failure on, though cancelled", async () => {
    const treeBefore = (await repository.runGitAsync(["write-tree"])).trim();
    const partial = new RecordingWrite();
    partial.undo = UndoMode.Index;
    partial.onRun = async () => {
      await repository.writeAsync("d.txt", "d\n");
      await repository.runGitAsync(["add", "d.txt"]);
      partial.hasWritten = true;
    };
    partial.failure = new GitFailedException("add", { text: "failed\n", source: UntrustedSource.Repository });
    await calls.rejectsAsync(GitFailedException, writes.runAsync(folders, await calls.basedOnAsync(), partial, null), FailureCode.Unavailable);
    const treeAfter = (await repository.runGitAsync(["write-tree"])).trim();

    const cancel = new AbortController();
    const cancelled = new RecordingWrite();
    cancelled.undo = UndoMode.Index;
    cancelled.onRun = async () => {
      await repository.writeAsync("e.txt", "e\n");
      await repository.runGitAsync(["add", "e.txt"]);
      cancelled.hasWritten = true;
      cancel.abort();
    };
    cancelled.failure = new Error("stopped");
    await calls.rejectsAsync(WriteOutcomeUnknownException, writes.runAsync(folders, await calls.basedOnAsync(), cancelled, null, cancel.signal), FailureCode.Git,
      GitCode.OutcomeUnknown);

    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => [t.undo, t.indexBefore, t.indexAfter]),
      [[UndoMode.Index, treeBefore, treeAfter], [UndoMode.Index, treeAfter, (await repository.runGitAsync(["write-tree"])).trim()]]);
  });

  test("refuses a write, running nothing and telling no folder is being written, while an undo's restore it stopped waiting for still runs in the repository", async () => {
    const restoring: string[] = [];
    const held = new WriteRunner(statuses, new RefSnapshotReader(runner, supervisor.context), journal, t => writing.push(t), t => written.push(t), t => {
      restoring.push(t);
      return true;
    }, WriteWorks.unreported());
    const write = new RecordingWrite();

    await calls.rejectsAsync(RestoreRunningException, held.runAsync(folders, await calls.basedOnAsync(), write, null), FailureCode.Refused);

    assert.deepEqual([write.ran, writing, written, restoring, journal.read(folders.commonGitFolder).entries], [[], [], [], [folders.top], []]);
  });

  test("leaves a write out of the journal when its refs can't be read after it, and passes on any other failure of that read", async () => {
    const unreadable = new FailingAfterReader(runner, supervisor.context);
    unreadable.failure = new GitFailedException("for-each-ref", { text: "failed\n", source: UntrustedSource.Repository });
    await new WriteRunner(statuses, unreadable, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported()).runAsync(folders, await calls.basedOnAsync(), new RecordingWrite(), null);
    assert.deepEqual(journal.read(folders.commonGitFolder).entries, []);

    const broken = new FailingAfterReader(runner, supervisor.context);
    await assert.rejects(new WriteRunner(statuses, broken, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported()).runAsync(folders, await calls.basedOnAsync(), new RecordingWrite(), null),
      { message: "unread" });
  });

  test("runs a write that makes a repository, telling its folder is being written and then was written, and journals it as not undoable with no moves", async () => {
    const write = new RecordingNewWrite(repository.folder);
    const repositories = new RepositoryReader(runner, new GitVersionReader(runner));

    await writes.runNewAsync(write, t => repositories.readAsync(t));

    assert.deepEqual([write.ran, writing, written], [1, [repository.folder], [repository.folder]]);
    assert.deepEqual(journal.read(folders.commonGitFolder).entries.map(t => [t.method, t.undo, t.branch, t.branchAfter, t.moves]), [[GitNames.initMethod, UndoMode.None, null, "main", []]]);
  });

  test("journals nothing for a made repository whose refs git can't read, and passes on any other failure of that read", async () => {
    const refusing = new RefusingReader(runner, supervisor.context);
    const made = new WriteRunner(statuses, refusing, journal, () => undefined, () => undefined, () => false, WriteWorks.unreported());
    const repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    refusing.failure = new NothingStagedException();

    await made.runNewAsync(new RecordingNewWrite(repository.folder), t => repositories.readAsync(t));
    refusing.failure = new Error("unread");
    await assert.rejects(made.runNewAsync(new RecordingNewWrite(repository.folder), t => repositories.readAsync(t)), { message: "unread" });

    assert.deepEqual(journal.read(folders.commonGitFolder).entries, []);
  });
});
