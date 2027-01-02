/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { CommandRun, NotificationAction, QualifiedName } from "@noldova/desktop.protocol";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import type { JsonValue } from "@noldova/context.json";
import {
  type DiffHunk,
  ConflictKind, ConflictResolution, DiffScope, DiffScopeKind, FailureCode, FileState, GitCode, GitCommitMessage, GitCommitSigning, GitConflict, type GitDiff, GitHooks, GitJournal, GitJournalEntry, GitMarkerCheck, GitOperation,
  GitPushDestination, GitRemote, GitRepositoryScan, GitSeenRepository, GitShownFile, GitStatus, LineKind, OperationKind, RemoteTransport, ScanEnd, SigningFormat, StatusEntry, StatusUpstream, UndoMode
} from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitDiscardOutcome } from "../../../src/app/enums/git-discard-outcome.ts";
import { GitViewPhase } from "../../../src/app/enums/git-view-phase.ts";
import { StatusMissingException } from "../../../src/app/exceptions/status-missing.exception.ts";
import { GitForcePushOffer } from "../../../src/app/models/git-force-push-offer.ts";
import { GitMissingContent } from "../../../src/app/models/git-missing-content.ts";
import { GitWriteTarget } from "../../../src/app/models/git-write-target.ts";
import { GitCommitDrafts } from "../../../src/app/services/git-commit-drafts.ts";
import { GitCommitPrefixes } from "../../../src/app/services/git-commit-prefixes.ts";
import { GitFolder } from "../../../src/app/services/git-folder.ts";
import { GitNewBranch } from "../../../src/app/services/git-new-branch.ts";
import { GitViewStateService } from "../../../src/app/services/git-view-state.service.ts";
import { FixtureLine, GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../fixtures/git-held-requests.fixture.ts";

class StartedState {
  public readonly state: GitViewStateService;
  public readonly chosen: WritableSignal<string | null>;

  public constructor(state: GitViewStateService, chosen: WritableSignal<string | null>) {
    this.state = state;
    this.chosen = chosen;
  }
}

describe("GitViewStateService", () => {
  const folder: string = GitFixtures.folder;

  const start = (context: FakeWindowPartContext): StartedState => {
    // The counted read after each refresh has its own spec, git-view-counts.spec.ts; these count and hold the uncounted reads alone.
    const chosen: WritableSignal<string | null> = GitFixtures.setUp(context, [GitViewStateService, { provide: GitViewStateService.countsLines, useValue: false }]);
    const state: GitViewStateService = TestBed.inject(GitViewStateService);
    TestBed.tick();
    return new StartedState(state, chosen);
  };

  const methods = (context: FakeWindowPartContext): readonly unknown[] => context.callsOf("requestAsync").map(t => t[0]);

  it("names what a file's missing contents are loaded by, a staged moved file with its old path, and nothing without a folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const moved: StatusEntry = new StatusEntry("new.ts", undefined, "old.ts", undefined, FileState.Renamed, FileState.Modified, null, null, null, null);
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status([moved]).toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));

    const named: readonly unknown[] = [DiffScopeKind.Staged, DiffScopeKind.Worktree].map(t => state.missingContentOf(t, "new.ts"));
    chosen.set(null);

    expect(named).toEqual([new GitMissingContent(folder, new DiffScope(DiffScopeKind.Staged), "new.ts", "old.ts"),
      new GitMissingContent(folder, new DiffScope(DiffScopeKind.Worktree), "new.ts")]);
    expect(state.missingContentOf(DiffScopeKind.Staged, "new.ts")).toBeNull();
  });

  it("watches the folder, shows its status, and moves the watch when the folder changes or goes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);

    expect(state.phase()).toBe(GitViewPhase.Loading);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    chosen.set("/work/other");
    TestBed.tick();
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    chosen.set(null);
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NoFolder);

    expect(state.status()).toBeNull();
    expect(context.callsOf("requestAsync").filter(t => !["git.status", "git.commitSigning"].includes(String(t[0])))).toEqual([
      ["git.watch", { folder }],
      ["git.unwatch", { folder }],
      ["git.watch", { folder: "/work/other" }],
      ["git.unwatch", { folder: "/work/other" }]
    ]);
  });

  it("keeps the lists shown as old once git takes too long to read them, by its event or a read, until a read ends in time or the folder changes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let isSlow: boolean = false;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": () => isSlow ? GitFixtures.failure(FailureCode.TimedOut) : GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    context.raiseEvent("git.statusStopped", { folder });
    const seen: boolean[] = [state.isStatusOld()];
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    context.raiseEvent("git.statusStopped", { folder: "/work/other" });
    seen.push(state.isStatusOld());
    context.raiseEvent("git.statusStopped", { folder });
    seen.push(state.isStatusOld());
    await state.refreshAsync();
    seen.push(state.isStatusOld());
    isSlow = true;
    await state.refreshAsync();
    seen.push(state.isStatusOld());
    const kept: readonly unknown[] = [state.phase(), state.failure(), Object.isNull(state.status())];
    chosen.set("/work/other");
    TestBed.tick();
    seen.push(state.isStatusOld());
    await GitFixtures.untilAsync(() => state.phase() !== GitViewPhase.Loading);

    expect(seen).toEqual([false, false, true, false, true, false]);
    expect([kept, state.phase()]).toEqual([[GitViewPhase.Ready, null, false], GitViewPhase.Failed]);
  });

  it("shows and logs a watch the runtime refuses, and logs an unwatch it refuses", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.watch": GitFixtures.lost("no watch"), "git.unwatch": GitFixtures.lost("no unwatch"), "git.status": GitFixtures.status().toJson() });
    const logged: Promise<void> = GitFixtures.loggedAsync(context, 2);
    const { state, chosen } = start(context);

    await GitFixtures.untilAsync(() => !Object.isNull(state.watchFailure()) && state.phase() === GitViewPhase.Ready);
    const shown: string | undefined = state.watchFailure()?.message;
    chosen.set(null);
    TestBed.tick();
    await logged;

    expect(shown).toBe("Changes made outside the Git view aren't followed, since the folder couldn't be watched: no watch");
    expect(context.callsOf("log")).toEqual([
      ["Changes made outside the Git view aren't followed, since the folder couldn't be watched: FailedRequest: no watch"],
      [`The Git view couldn't stop watching ${folder}: FailedRequest: no unwatch`]
    ]);
    expect(state.watchFailure()).toBeNull();
  });

  it("logs nothing and shows no watch failure for a folder that isn't a repository, and on the window's focus watches and reads it again until it is one", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const outside: Readonly<Record<string, JsonValue | Error>> = { ...GitFixtures.watching, "git.watch": GitFixtures.failure(FailureCode.NotRepository), "git.status": GitFixtures.failure(FailureCode.NotRepository) };
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.watch"], outside);
    const { state } = start(context);
    await held.answerAsync("git.watch", GitFixtures.failure(FailureCode.NotRepository));
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NotRepository);
    const quiet: readonly unknown[] = [state.watchFailure(), context.callsOf("log")];

    window.dispatchEvent(new Event("focus"));
    await held.answerAsync("git.watch", GitFixtures.failure(FailureCode.NotRepository));
    await GitFixtures.untilAsync(() => methods(context).filter(t => t === "git.status").length === 2);
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    window.dispatchEvent(new Event("focus"));
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    window.dispatchEvent(new Event("focus"));
    await GitFixtures.untilAsync(() => methods(context).filter(t => t === "git.commitSigning").length === 2);

    expect(quiet).toEqual([null, []]);
    expect([state.watchFailure(), context.callsOf("log"), methods(context).filter(t => t === "git.watch").length]).toEqual([null, [], 3]);
  });

  it("hands an unwatch that fails other than through Desktop to the error handler, and logs nothing", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const broken: TypeError = new TypeError("broken unwatch");
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.unwatch": broken, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    const handled: Promise<unknown> = new Promise(resolve => vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(resolve));

    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    chosen.set(null);
    TestBed.tick();

    expect([await handled, context.callsOf("log")]).toEqual([broken, []]);
  });

  it("watches again and reads the status when asked to follow again, and clears the watch failure once the watch holds", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let fails: boolean = true;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.watch": () => fails ? GitFixtures.lost("no watch") : null, "git.status": GitFixtures.status().toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.watchFailure()));
    fails = false;
    const reads: number = methods(context).filter(t => t === "git.status").length;

    await state.followAgainAsync();

    expect(state.watchFailure()).toBeNull();
    expect(methods(context).filter(t => t === "git.watch")).toEqual(["git.watch", "git.watch"]);
    expect(methods(context).filter(t => t === "git.status").length).toBe(reads + 1);
  });

  it("watches nothing when asked to follow again with no folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    chosen.set(null);
    TestBed.tick();
    const before: readonly unknown[] = methods(context);

    await state.followAgainAsync();

    expect(methods(context)).toEqual(before);
  });

  it("drops a watch failure that comes back after the folder changed", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.watch"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const logged: Promise<void> = GitFixtures.loggedAsync(context, 1);
    const { state, chosen } = start(context);
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.watch", GitFixtures.lost("late"));
    await held.answerAsync("git.watch", null);
    await logged;

    expect(context.callsOf("log")).toEqual([["Changes made outside the Git view aren't followed, since the folder couldn't be watched: FailedRequest: late"]]);
    expect(state.watchFailure()).toBeNull();
  });

  it("shows the app's folder failure, not No folder, while the folder provider throws, and the folder again once it reads", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const broken: WritableSignal<boolean> = signal(false);
    onTestFinished(GitFolder.provide(context, computed((): string => {
      if (broken())
        throw new Error("No chat is shown.");
      return folder;
    })));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }, GitViewStateService] });
    const state: GitViewStateService = TestBed.inject(GitViewStateService);
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    broken.set(true);
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.FolderFailed);
    const failed: readonly unknown[] = [state.readFailure()?.message, state.status()];
    broken.set(false);
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    expect(failed).toEqual(["No chat is shown.", null]);
  });

  it("shows No folder, with no failure, when the app gives no folder, and pushes nothing then", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    chosen.set(null);
    TestBed.tick();

    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NoFolder);
    const pushed: boolean = await state.pushAsync();

    expect([state.readFailure()?.message, pushed, context.callsOf("requestAsync").some(t => t[0] === "git.push"), context.callsOf("postNotificationAsync")]).toEqual([undefined, false, false, []]);
  });

  it("reads the status again when its folder changes on disk, and ignores another folder's change", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    context.raiseEvent("git.changed", { folder: "/work/other" });
    context.raiseEvent("git.changed", { folder });

    const reads: readonly unknown[] = context.callsOf("requestAsync").filter(t => t[0] === "git.status").map(t => t[1]);
    expect(reads.filter(t => JSON.stringify(t).includes("counted"))).toEqual([{ folder, counted: false }, { folder, counted: false }]);
  });

  it("keeps only the latest read's answer when an earlier read answers after it", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], GitFixtures.watching);
    const { state } = start(context);
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "opened" }).toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const early: Promise<void> = state.refreshAsync();
    // Reads asked for in one turn share a read; the late one is asked for in the next.
    await Promise.resolve();
    const late: Promise<void> = state.refreshAsync();
    const [earlyAnswer, lateAnswer] = [await held.nextAsync("git.status"), await held.nextAsync("git.status")];
    lateAnswer(GitFixtures.status([], null, { fingerprint: "late" }).toJson());
    await late;
    const shown: string | undefined = state.status()?.fingerprint;
    earlyAnswer(GitFixtures.status([], null, { fingerprint: "early" }).toJson());
    await early;

    expect([shown, state.status()?.fingerprint]).toEqual(["late", "late"]);
  });

  it("keeps the lists it shows, with no failure, when the pages of every read keep moving, and reads again until one holds still", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const entry: StatusEntry = GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified);
    const paged = (fingerprint: string): JsonValue => new GitStatus("main", null, null, [entry], false, fingerprint, null, null, 0, null, true).toJson();
    let moving: boolean = false;
    let reads: number = 0;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": () => moving ? paged(`moving${++reads}`) : GitFixtures.status([entry], null, { fingerprint: `still${++reads}` }).toJson(),
      "git.statusEntries": () => {
        moving = reads < 4;
        return GitFixtures.failure(FailureCode.Stale);
      }
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const shown: string | undefined = state.status()?.fingerprint;
    moving = true;

    context.raiseEvent("git.changed", { folder });
    await GitFixtures.untilAsync(() => state.status()?.fingerprint === "still5");

    expect([shown, state.phase(), state.failure(), reads]).toEqual(["still1", GitViewPhase.Ready, null, 5]);
  });

  it("shows a failure in place of the lists when the pages of every read keep moving while the folder opens", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": new GitStatus("main", null, null, [GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], false, "f1", null, null, 0, null, true).toJson(),
      "git.statusEntries": GitFixtures.failure(FailureCode.Stale, null, "The page is gone.")
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.failure()));

    expect([state.phase() === GitViewPhase.Ready, state.status(), state.failure()?.message]).toEqual([false, null, "The page is gone."]);
  });

  it("ignores an earlier read's failure once a later read has answered", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], GitFixtures.watching);
    const { state } = start(context);
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "opened" }).toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const early: Promise<void> = state.refreshAsync();
    // Reads asked for in one turn share a read; the late one is asked for in the next.
    await Promise.resolve();
    const late: Promise<void> = state.refreshAsync();
    const [earlyAnswer, lateAnswer] = [await held.nextAsync("git.status"), await held.nextAsync("git.status")];
    lateAnswer(GitFixtures.status([], null, { fingerprint: "late" }).toJson());
    await late;
    earlyAnswer(GitFixtures.failure(FailureCode.Git, GitCode.IndexLocked, "The index is locked."));
    await early;

    expect([state.phase(), state.status()?.fingerprint, state.failure()]).toEqual([GitViewPhase.Ready, "late", null]);
  });

  it.each([
    [GitFixtures.failure(FailureCode.NotRepository), GitViewPhase.NotRepository],
    [GitFixtures.failure(FailureCode.Unavailable, GitCode.FolderUnreadable), GitViewPhase.FolderUnreadable],
    [GitFixtures.failure(FailureCode.Unavailable, GitCode.GitMissing), GitViewPhase.GitMissing],
    [GitFixtures.failure(FailureCode.Unavailable, GitCode.GitTooOld), GitViewPhase.GitTooOld],
    [GitFixtures.failure(FailureCode.Git, GitCode.UnsafeRepository, "Git refused."), GitViewPhase.Failed]
  ])("shows the phase a failed status read names", async (failure, phase) => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": failure });
    const { state } = start(context);

    await GitFixtures.untilAsync(() => state.phase() === phase);
    expect([state.status(), state.failure()?.message]).toEqual([null, "Git refused."]);
  });

  it("shows a request the window fails or an answer it can't read as a failure, and clears it once a read succeeds", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let answer: JsonValue | Error = GitFixtures.lost("The runtime stopped.");
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": () => answer });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.failure()));
    const lost: string | undefined = state.failure()?.message;

    answer = "lost";
    await state.refreshAsync();
    const unreadable: readonly unknown[] = [state.phase(), !Object.isNull(state.failure())];
    answer = GitFixtures.status().toJson();
    await state.refreshAsync();

    expect([lost, unreadable]).toEqual(["The runtime stopped.", [GitViewPhase.Failed, true]]);
    expect([state.phase(), state.failure()]).toEqual([GitViewPhase.Ready, null]);
  });

  it("passes on an error that is neither the window's failure nor an unreadable answer, rather than showing it as git's", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const bug = new TypeError("Not a function.");
    let broken: boolean = false;
    const answer = (value: JsonValue): (() => JsonValue | Error) => () => broken ? bug : value;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": answer(GitFixtures.status().toJson()), "git.watch": () => broken ? bug : GitFixtures.failure(FailureCode.NotRepository), "git.branches": answer(GitFixtures.branches("main", ["main"]).toJson()),
      "git.pullHooks": answer(new GitHooks([]).toJson()), "git.stage": answer(null)
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    broken = true;

    const failures: readonly unknown[] = [
      await state.refreshAsync().then(() => null, (error: unknown) => error), await state.loadBranchesAsync().then(() => null, (error: unknown) => error),
      await state.loadPullHooksAsync().then(() => null, (error: unknown) => error), await state.followAgainAsync().then(() => null, (error: unknown) => error),
      await state.stageAsync(["a.ts"]).then(() => null, (error: unknown) => error)
    ];

    expect(failures).toEqual([bug, bug, bug, bug, bug]);
    expect([state.phase(), state.failure(), state.watchFailure(), state.busy(), context.callsOf("log")]).toEqual([GitViewPhase.Ready, null, null, false, []]);
  });

  it("can't undo a discard without a folder or a discard kept in a checkpoint, and passes on a journal read that fails for another reason", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const broken: Error = new Error("The runtime went away.");
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.journal": broken, "git.status": GitFixtures.status([]).toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.undoDiscardAsync();
    const rejected: unknown = await state.canUndoDiscardAsync().catch((error: unknown) => error);
    chosen.set(null);

    expect([await state.canUndoDiscardAsync(), rejected, methods(context).filter(t => t === "git.undo")]).toEqual([false, broken, []]);
  });

  it("sends each write with the status's fingerprint, or a discard with the one its dialog counted from, then reads the status again", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.stage": null, "git.unstage": null, "git.switchBranch": null, "git.createBranch": null, "git.push": null, "git.pull": null,
      "git.stageLines": null, "git.unstageLines": null, "git.discard": null, "git.status": GitFixtures.status([], null, { fingerprint: "f9" }).toJson()
    });
    const { state } = start(context);
    const unread: GitWriteTarget | null = state.target();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const hunks: readonly DiffHunk[] = GitFixtures.diff("a.ts", new FixtureLine(LineKind.Added, "a")).files.flatMap(t => t.hunks);

    await state.stageAsync(["a.ts"]);
    await state.unstageAsync(["b.ts"]);
    await state.switchBranchAsync("main");
    await state.createBranchAsync("feature");
    await state.pushAsync();
    await state.pullAsync();
    await state.stageLinesAsync("a.ts", [1], hunks, false);
    await state.stageLinesAsync("b.ts", [2, 3], [], true);
    await state.discardAsync(["c.ts"]);
    await state.discardAsync(["d.ts"], new GitWriteTarget(folder, GitFixtures.status([], null, { fingerprint: "f8" })));

    expect([unread, state.target()?.basedOn]).toEqual([null, "f9"]);
    expect(context.callsOf("requestAsync").filter(t => !["git.status", "git.watch", "git.commitSigning"].includes(String(t[0])))).toEqual([
      ["git.stage", { folder, paths: ["a.ts"], basedOn: "f9", progress: expect.any(String) }],
      ["git.unstage", { folder, paths: ["b.ts"], basedOn: "f9" }],
      ["git.switchBranch", { folder, name: "main", basedOn: "f9" }],
      ["git.createBranch", { folder, name: "feature", basedOn: "f9" }],
      ["git.push", { folder, basedOn: "f9" }],
      ["git.pull", { folder, basedOn: "f9" }],
      ["git.stageLines", { folder, path: "a.ts", lines: [1], hunks: hunks.map(t => t.toJson()), basedOn: "f9" }],
      ["git.unstageLines", { folder, path: "b.ts", lines: [2, 3], hunks: [], basedOn: "f9" }],
      ["git.discard", { folder, paths: ["c.ts"], basedOn: "f9" }],
      ["git.discard", { folder, paths: ["d.ts"], basedOn: "f8" }]
    ]);
    expect(methods(context).filter(t => t === "git.status")).toHaveLength(11);
  });

  it("tells why lines weren't staged when the file has other changes than the ones shown, and reads the status again", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.stageLines": GitFixtures.failure(FailureCode.Stale, null, "The file changed.")
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const reads = (): number => context.callsOf("requestAsync").filter(t => t[0] === "git.status").length;
    const before: number = reads();

    const isStaged: boolean = await state.stageLinesAsync("a.ts", [0], [], false);

    expect([isStaged, reads() > before]).toEqual([false, true]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Stage", "The file changed.")]]);
  });

  it("answers Discarded for a discard that ran, Moved for one the runtime refused as Stale, and NotDiscarded for any other failure", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let discard: JsonValue | Error = null;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.journal": new GitJournal([]).toJson(), "git.discard": () => discard });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const ran: GitDiscardOutcome = await state.discardAsync(["a.ts"]);
    discard = GitFixtures.failure(FailureCode.Stale);
    const moved: GitDiscardOutcome = await state.discardAllAsync();
    discard = GitFixtures.failure(FailureCode.Git);
    const failed: GitDiscardOutcome = await state.discardAsync(["a.ts"]);

    expect([ran, moved, failed]).toEqual([GitDiscardOutcome.Discarded, GitDiscardOutcome.Moved, GitDiscardOutcome.NotDiscarded]);
  });

  it("empties the field of a commit that ends after the view left its folder, also once the view is back in it, and keeps what was typed there since", async () => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    const showAsync = async (path: string): Promise<string> => {
      chosen.set(path);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      return state.message();
    };
    const commitAwayAsync = async (typed: string, isBack: boolean, since: string | null): Promise<readonly string[]> => {
      await showAsync(folder);
      state.typeMessage(typed);
      const commit: Promise<boolean> = state.commitAsync(typed);
      const elsewhere: string = await showAsync("/work/other");
      if (isBack)
        await showAsync(folder);
      if (!Object.isNull(since))
        state.typeMessage(since);
      await held.answerAsync("git.commit", null);
      await commit;
      return [elsewhere, state.message(), await showAsync(folder)];
    };

    const away: readonly string[] = await commitAwayAsync("Fix one", false, null);
    const back: readonly string[] = await commitAwayAsync("Fix two", true, null);
    const typed: readonly string[] = await commitAwayAsync("Fix three", true, "Fix four");

    expect([away, back, typed]).toEqual([["", "", ""], ["", "", ""], ["", "Fix four", "Fix four"]]);
  });

  it("keeps a message typed while a commit still runs, and empties the field otherwise", async () => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const commitAsync = async (since: string | null): Promise<readonly (boolean | string)[]> => {
      state.typeMessage("Fix one");
      const commit: Promise<boolean> = state.commitAsync("Fix one");
      if (!Object.isNull(since))
        state.typeMessage(since);
      await held.answerAsync("git.commit", null);
      return [await commit, state.message(), GitCommitDrafts.messageOf(folder)];
    };

    expect([await commitAsync("Fix two"), await commitAsync(null)]).toEqual([[true, "Fix two", "Fix two"], [true, "", ""]]);
  });

  it("keeps the message of a commit Git refuses after the view left its folder, and none once the person empties the field", async () => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    const showAsync = async (path: string): Promise<void> => {
      chosen.set(path);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    };
    await showAsync(folder);
    state.typeMessage("Fix one");
    const commit: Promise<boolean> = state.commitAsync("Fix one");
    await showAsync("/work/other");
    await held.answerAsync("git.commit", GitFixtures.failure(FailureCode.Git));
    const committed: boolean = await commit;
    await showAsync(folder);
    const refused: string = state.message();
    state.typeMessage("");

    expect([committed, refused, state.message(), GitCommitDrafts.messageOf(folder)]).toEqual([false, "Fix one", "", ""]);
  });

  it("drops only the committed message, and pushes nothing of a branch without an upstream, when a commit ends while the view is hidden and its folder already another one, also once that folder is back", async () => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    GitCommitDrafts.keep("/work/other", "For the other one");
    state.typeMessage("Fix one");

    const commit: Promise<void> = state.commitAndPushAsync("Fix one");
    chosen.set("/work/other");
    await held.answerAsync("git.commit", null);
    await commit;
    const kept: readonly string[] = [folder, "/work/other"].map(t => GitCommitDrafts.messageOf(t));
    chosen.set(folder);
    TestBed.tick();

    expect([kept, state.message(), methods(context).filter(t => t === "git.push")]).toEqual([["", "For the other one"], "", []]);
  });

  it("keeps the message being typed with its repository when another one is shown, and commits each one's own text in it", async () => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.commit": null, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)]).toJson() });
    const { state, chosen } = start(context);
    const showAsync = async (shown: string): Promise<string> => {
      chosen.set(shown);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      return state.message();
    };
    await showAsync(folder);
    state.typeMessage("Fix one, half wri");

    const inOther: string = await showAsync("/work/other");
    state.typeMessage("For the other one");
    const back: string = await showAsync(folder);
    const inOtherAgain: string = await showAsync("/work/other");
    await state.commitAsync(state.commitMessage());
    const afterCommit: string = await showAsync(folder);

    expect([inOther, back, inOtherAgain, afterCommit]).toEqual(["", "Fix one, half wri", "For the other one", "Fix one, half wri"]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.commit").map(t => t[1])).toEqual([expect.objectContaining({ folder: "/work/other", message: "For the other one" })]);
  });

  const refused: Error = GitFixtures.failure(FailureCode.Git, GitCode.HookFailed, "The hook refused.", null, "c1");
  const stale: Error = GitFixtures.failure(FailureCode.Stale);
  const moved: Error = GitFixtures.failure(FailureCode.Stale, null, "The repository changed.");
  const stageMovedNote: string = "The repository changed since this list was shown, so nothing was staged. Check the list and try again.";
  const unstageMovedNote: string = "The repository changed since this list was shown, so nothing was unstaged. Check the list and try again.";
  const movedNote: string = "The changes moved since the view showed them, so nothing was committed. Check them and commit again.";
  const runs: readonly (readonly [string, (state: GitViewStateService) => Promise<unknown>, string, JsonValue | Error, string, readonly unknown[]])[] = [
    ["a Stage all that ends", t => t.stageAllAsync(), "git.stage", null, "Fix one", []],
    ["a Stage all that the runtime refuses as stale", t => t.stageAllAsync(), "git.stage", moved, "Fix one", [GitFixtures.warnedNotice("Stage: project", stageMovedNote)]],
    ["a Push that the runtime refuses as stale", t => t.pushAsync(), "git.push", moved, "Fix one", [GitFixtures.failedNotice("Push: project", "The repository changed.")]],
    ["a Discard that the runtime refuses as stale", t => t.discardAsync(["a.ts"]), "git.discard", moved, "Fix one", [GitFixtures.failedNotice("Discard: project", "The repository changed.")]],
    ["a Stage all that fails", t => t.stageAllAsync(), "git.stage", refused, "Fix one", [GitFixtures.failedNotice("Stage: project", "The hook refused.", [GitFixtures.showDetails("c1")])]],
    ["a Commit that ends", t => t.commitAsync("Fix one"), "git.commit", null, "", []],
    ["a Commit that fails", t => t.commitAsync("Fix one"), "git.commit", refused, "Fix one", [GitFixtures.failedNotice("Commit: project", "The hook refused.", [GitFixtures.showDetails("c1")])]],
    ["a Commit whose changes moved", t => t.commitAsync("Fix one"), "git.commit", stale, "Fix one", [GitFixtures.warnedNotice("Commit: project", movedNote)]],
    ["a Push that fails", t => t.pushAsync(), "git.push", refused, "Fix one", [GitFixtures.failedNotice("Push: project", "The hook refused.", [GitFixtures.showDetails("c1")])]]
  ];

  const listMoves: readonly (readonly [string, (state: GitViewStateService) => Promise<boolean>, string, string, string])[] = [
    ["a Stage", t => t.stageAsync(["a.ts"]), "git.stage", "Stage", stageMovedNote],
    ["a Stage all", t => t.stageAllAsync(), "git.stage", "Stage", stageMovedNote],
    ["an Unstage", t => t.unstageAsync(["b.ts"]), "git.unstage", "Unstage", unstageMovedNote],
    ["an Unstage all", t => t.unstageAllAsync(), "git.unstage", "Unstage", unstageMovedNote]
  ];

  it.each(listMoves)("says that nothing was done when the runtime refuses %s as stale, and tells one that stopped partway or failed as the runtime does", async (_name, run, method, action, note) => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let answer: Error = moved;
    const entries: readonly StatusEntry[] = [
      GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified), GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)
    ];
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson(), [method]: () => answer });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const isDone: boolean = await run(state);
    answer = GitFixtures.failure(FailureCode.Refused, null, "2 of 3 files were staged, then it stopped.");
    await run(state);

    expect([isDone, state.staged(), state.busy()]).toEqual([false, 1, false]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.warnedNotice(action, note)], [GitFixtures.failedNotice(action, "2 of 3 files were staged, then it stopped.")]]);
  });

  it.each(runs)("keeps %s in the repository it began in when another one is shown meanwhile, whose lists and message stay its own", async (_name, run, method, answer, draft, notices) => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let isOther: boolean = false;
    let otherFile: string = "b.ts";
    const statusOf = (path: string, fingerprint: string): JsonValue =>
      GitFixtures.status([GitFixtures.entry(path, FileState.Unmodified, FileState.Modified)], new StatusUpstream("origin/main", 1, 0, false), { fingerprint }).toJson();
    const held: GitHeldRequests = new GitHeldRequests(context, [method], {
      ...GitFixtures.watching, "git.status": () => isOther ? statusOf(otherFile, "other") : statusOf("a.ts", "first")
    });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    state.typeMessage("Fix one");

    const running: Promise<unknown> = run(state);
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync(method);
    isOther = true;
    chosen.set("/work/other");
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    state.typeMessage("For the other one");
    otherFile = "c.ts";
    context.raiseEvent("git.changed", { folder: "/work/other" });
    await GitFixtures.untilAsync(() => state.status()?.entries[0]?.path === "c.ts");
    const elsewhere: string | null = state.writesElsewhere();
    const shown: GitStatus | null = state.status();
    settle(answer);
    await running;

    expect(state.status()).toBe(shown);
    expect([elsewhere, state.writesElsewhere(), state.busy(), state.message(), GitCommitDrafts.messageOf(folder), GitCommitDrafts.messageOf("/work/other")])
      .toEqual([folder, null, false, "For the other one", draft, "For the other one"]);
    expect(context.callsOf("requestAsync").filter(t => ["git.stage", "git.commit", "git.push", "git.discard"].includes(String(t[0]))))
      .toEqual([[method, expect.objectContaining({ folder, basedOn: "first" })]]);
    expect(context.callsOf("postNotificationAsync")).toEqual(notices.map(t => [t]));
  });

  const made: string = "89abcdef0123456789abcdef0123456789abcdef";
  const behind: Error = GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The branch is behind its upstream.");
  const isAhead: StatusUpstream = new StatusUpstream("origin/main", 1, 0, false, "0".repeat(40));
  const isBehind: StatusUpstream = new StatusUpstream("origin/main", 1, 2, false, "0".repeat(40));
  const remote: GitRemote = new GitRemote("origin", "example.com", "team/project", RemoteTransport.Https);
  const pushes: readonly (readonly [string, JsonValue | Error, () => JsonValue | Error, readonly unknown[], boolean])[] = [
    ["pushes the commit", null, () => GitFixtures.status([], isAhead, { head: made, fingerprint: "after", remote }).toJson(), [], true],
    ["says that the push was refused", refused, () => GitFixtures.status([], isAhead, { head: made, fingerprint: "after", remote }).toJson(),
      [GitFixtures.failedNotice("Push: project", "The hook refused.", [GitFixtures.showDetails("c1")])], true],
    ["says that the repository moved before the push ran", GitFixtures.failure(FailureCode.Stale, null, "The repository changed."),
      () => GitFixtures.status([], isAhead, { head: made, fingerprint: "after", remote }).toJson(), [GitFixtures.failedNotice("Push: project", "The repository changed.")], true],
    ["offers the force push for that repository", behind, () => GitFixtures.status([], isBehind, { head: made, fingerprint: "after", remote }).toJson(),
      [GitFixtures.failedNotice("Push: project", "The branch is behind its upstream.", [new NotificationAction("Force push\u2026",
        new CommandRun(QualifiedName.parse("git.forcePushChanges"), new GitForcePushOffer(folder, "main", "origin/main", "0".repeat(40), made, "after", "to").toJson()))])], true],
    ["pushes nothing once its branch changed", null, () => GitFixtures.status([], isAhead, { head: made, branch: "other", remote }).toJson(),
      [GitFixtures.warnedNotice("Push: project", "The branch, upstream or changes moved. Nothing was pushed. Check the Git view before pushing again.")], false],
    ["pushes nothing once another repository came in its place", null, () => GitFixtures.status([], isAhead, { head: made, remote, repository: "r2" }).toJson(),
      [GitFixtures.warnedNotice("Push: project", "The branch, upstream or changes moved. Nothing was pushed. Check the Git view before pushing again.")], false],
    ["pushes nothing once its remote's address changed", null,
      () => GitFixtures.status([], isAhead, { head: made, remote: new GitRemote("origin", "example.com", "team/project", RemoteTransport.Https, undefined, "other") }).toJson(),
      [GitFixtures.warnedNotice("Push: project", "The branch, upstream or changes moved. Nothing was pushed. Check the Git view before pushing again.")], false],
    ["says that the commit isn't pushed when its status can't be read", null, () => GitFixtures.failure(FailureCode.TimedOut),
      [GitFixtures.warnedNotice("Push: project", "The commit is made, but not pushed yet. Show project in the Git view to push it.")], false]
  ];

  it.each(pushes)("ends a Commit and push in the repository it began in when another one is shown before the commit ends: %s", async (_name, answer, after, notices, isSent) => {
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let statusOf: () => JsonValue | Error = () => GitFixtures.status([], isAhead, { fingerprint: "before", remote }).toJson();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.push": answer, "git.status": () => statusOf() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const running: Promise<void> = state.commitAndPushAsync("Fix one");
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.commit");
    statusOf = () => GitFixtures.status([], null, { fingerprint: "other" }).toJson();
    chosen.set("/work/other");
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const shown: GitStatus | null = state.status();
    statusOf = after;
    settle(made);
    await running;

    expect(state.status()).toBe(shown);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.push").map(t => t[1])).toEqual(isSent ? [{ folder, basedOn: "after", destination: "to" }] : []);
    expect(context.callsOf("postNotificationAsync")).toEqual(notices.map(t => [t]));
  });

  it("passes on a status read that fails outside Git between the commit and the push of a repository the view has left", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let statusOf: () => JsonValue | Error = () => GitFixtures.status([], isAhead).toJson();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": () => statusOf() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const running: Promise<void> = state.commitAndPushAsync("Fix one");
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.commit");
    chosen.set("/work/other");
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    statusOf = () => new Error("status broke");
    settle(made);

    await expect(running).rejects.toThrow("status broke");
  });

  const unread: string = "The commit is made, but not pushed: the address it would go to couldn't be read. Push it from the Git view.";
  it.each([
    ["shown", "a remote whose addresses can't be read", GitFixtures.failure(FailureCode.Git), remote, "Push"], ["shown", "no remote", null, null, "Push"],
    ["left", "a remote whose addresses can't be read", GitFixtures.failure(FailureCode.Git), remote, "Push: project"], ["left", "no remote", null, null, "Push: project"]
  ] as const)("commits but pushes nothing, and says so, from a repository %s with %s", async (place, _name, destination, at, title) => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let head: string = "0123456789abcdef0123456789abcdef01234567";
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], {
      ...GitFixtures.watching, "git.pushDestination": destination, "git.status": () => GitFixtures.status([], isAhead, { head, remote: at }).toJson()
    });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const running: Promise<void> = state.commitAndPushAsync("Fix one");
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.commit");
    if (place === "left") {
      chosen.set("/work/other");
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    }
    head = made;
    settle(made);
    await running;

    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.push")).toEqual([]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.warnedNotice(title, unread)]]);
  });

  it("passes on a read of the push's destination that fails outside Git, before anything is committed", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.commit": made, "git.pushDestination": new Error("read broke"), "git.status": GitFixtures.status([], isAhead, { remote }).toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await expect(state.commitAndPushAsync("Fix one")).rejects.toThrow("read broke");

    expect(methods(context).filter(t => t === "git.commit")).toEqual([]);
  });

  it("reads where a push goes before the commit, sends it with the push, and says why when the runtime finds another destination, in the repository shown too", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let head: string = "0123456789abcdef0123456789abcdef01234567";
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.push": GitFixtures.failure(FailureCode.Stale, null, "The address changed."),
      "git.commit": () => head = made, "git.status": () => GitFixtures.status([], isAhead, { head, remote, fingerprint: head.slice(0, 2) }).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.commitAndPushAsync("Fix one");

    expect(context.callsOf("requestAsync").filter(t => ["git.pushDestination", "git.commit", "git.push"].includes(String(t[0])))).toEqual([
      ["git.pushDestination", { folder, remote: "origin" }], ["git.commit", { folder, message: "Fix one", basedOn: "01" }], ["git.push", { folder, basedOn: "89", destination: "to" }]
    ]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The address changed.")]]);
  });

  it.each([["a Commit and push", "git.push", "Push: project"], ["a New branch", "git.createBranch", "Create branch"]] as const)(
    "holds back another write while %s still writes to the repository the view left and came back to, then reads that repository again", async (_name, method, running) => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      let head: string = "0123456789abcdef0123456789abcdef01234567";
      const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit", method], {
        ...GitFixtures.watching, "git.fetch": null, "git.status": () => GitFixtures.status([], isAhead, { head, remote }).toJson()
      });
      const { state, chosen } = start(context);
      const showAsync = async (shown: string): Promise<void> => {
        chosen.set(shown);
        TestBed.tick();
        await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      };
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      let answer: (name: string | null) => void = () => undefined;
      const ask = vi.spyOn(GitNewBranch, "askAsync").mockImplementation(() => new Promise<string | null>(resolve => answer = resolve));
      onTestFinished(() => ask.mockRestore());
      const statuses = (): number => context.callsOf("requestAsync").filter(t => t[0] === "git.status" && JSON.stringify(t[1]).includes(folder)).length;

      const writing: Promise<void> = method === "git.push" ? state.commitAndPushAsync("Fix one") : state.newBranchAsync();
      const committed: ((answer: JsonValue | Error) => void) | null = method === "git.push" ? await held.nextAsync("git.commit") : null;
      await showAsync("/work/other");
      head = made;
      committed?.(made);
      answer("topic");
      const settle: (answer: JsonValue | Error) => void = await held.nextAsync(method);
      await showAsync(folder);
      const during: readonly unknown[] = [state.busy(), state.canWrite(), await state.fetchAsync(), methods(context).filter(t => t === "git.fetch")];
      const before: number = statuses();
      settle(null);
      await writing;

      expect(during).toEqual([true, false, false, []]);
      expect([state.busy(), statuses() > before]).toEqual([false, true]);
      expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.warnedNotice("Fetch", expect.stringContaining(running))]]);
    });

  it.each([["the one shown", folder], ["the one left", "/work/other"]])("creates a new branch in the repository its dialog named, when that is %s as the person answers", async (_name, shown) => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.createBranch": null, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    const asked: string[] = [];
    let answer: (name: string | null) => void = () => undefined;
    const ask = vi.spyOn(GitNewBranch, "askAsync").mockImplementation((_dialogs, name) => {
      asked.push(name);
      return new Promise<string | null>(resolve => answer = resolve);
    });
    onTestFinished(() => ask.mockRestore());
    await state.newBranchAsync();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const refusing: Promise<void> = state.newBranchAsync();
    answer(null);
    await refusing;
    const creating: Promise<void> = state.newBranchAsync();
    chosen.set(shown);
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    answer("topic");
    await creating;

    expect(asked).toEqual(["project", "project"]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.createBranch")).toEqual([["git.createBranch", { folder, name: "topic", basedOn: "f1", seen: GitFixtures.seen() }]]);
  });

  it.each([["in the history's repository", "/work/parent/child"], ["around it", "/work"], ["that is that repository itself", "/work/parent"]])(
    "writes nothing, and shows that it reads, while the root of the page in front is looked through, which is a folder %s", async (_name, root) => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const held: GitHeldRequests = new GitHeldRequests(context, ["git.scanRepositories"], {
        ...GitFixtures.watching, "git.stage": null, "git.commit": null,
        "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Modified)]).toJson()
      });
      const roots: WritableSignal<readonly string[]> = signal([]);
      const isHistoryInFront: WritableSignal<boolean> = signal(true);
      onTestFinished(GitFolder.provideRoots(context, roots, signal(null)));
      onTestFinished(GitFolder.follow(signal("/work/parent"), isHistoryInFront));
      TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }, GitViewStateService, { provide: GitViewStateService.countsLines, useValue: false }] });
      const state: GitViewStateService = TestBed.inject(GitViewStateService);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      const before: string | null = state.folder();

      isHistoryInFront.set(false);
      roots.set([root]);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() !== GitViewPhase.Ready);
      const meanwhile: readonly unknown[] = [state.folder(), state.phase(), state.canStageAll(), await state.stageAllAsync(), await state.commitAsync("Fix one")];
      await held.answerAsync("git.scanRepositories", new GitRepositoryScan(ScanEnd.Complete, ["/work/parent/child"]).toJson());
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
      const found: string | null = state.folder();
      roots.set(["/work/next"]);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Loading);
      roots.set([]);
      TestBed.tick();
      await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NoFolder);

      expect([before, meanwhile, found]).toEqual(["/work/parent", [null, GitViewPhase.Loading, false, false, false], "/work/parent/child"]);
      expect(methods(context).filter(t => ["git.stage", "git.commit"].includes(String(t)))).toEqual([]);
    });

  it("names the repository of a write that still runs when another write is tried in the one shown", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.stash"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const running: Promise<boolean> = state.stashAsync();
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.stash");
    chosen.set("/work/other");
    TestBed.tick();
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    await state.commitAsync("Fix one");
    settle(null);
    await running;

    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.warnedNotice("Commit", expect.stringMatching(/^Git is still running .+: project\. Try again once it ends\.$/))]]);
    expect(methods(context)).not.toContain("git.commit");
  });

  it("clears the message after a commit, keeps it and warns when the status moved, and posts other refusals as errors titled Commit", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let commit: JsonValue | Error = null;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commit": () => commit });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    state.message.set("Fix it");
    commit = GitFixtures.failure(FailureCode.Stale);
    const isStaleCommitted: boolean = await state.commitAsync("Fix it");
    const afterStale: readonly unknown[] = [state.message(), context.callsOf("postNotificationAsync").length];
    commit = GitFixtures.failure(FailureCode.Git, GitCode.HookFailed, "The hook refused.", null, "c1");
    const isRefusedCommitted: boolean = await state.commitAsync("Fix it");
    const afterRefusal: string = state.message();
    commit = GitFixtures.lost("The runtime stopped.");
    await state.commitAsync("Fix it");
    commit = null;
    const isCommitted: boolean = await state.commitAsync("Fix it");

    expect([isStaleCommitted, afterStale, isRefusedCommitted, afterRefusal, isCommitted, state.message(), state.failure()])
      .toEqual([false, ["Fix it", 1], false, "Fix it", true, "", null]);
    expect(context.callsOf("postNotificationAsync")).toEqual([
      [GitFixtures.warnedNotice("Commit", "The changes moved since the view showed them, so nothing was committed. Check them and commit again.")],
      [GitFixtures.failedNotice("Commit", "The hook refused.", [GitFixtures.showDetails("c1")])], [GitFixtures.failedNotice("Commit", "The runtime stopped.")]]);
  });

  it("posts why an undo was refused when the status or a ref it would put back moved, so an Undo never looks done when nothing was undone", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const entry: GitJournalEntry = new GitJournalEntry("7", "git.discard", "2026-11-30T17:46:00Z", "develop", "develop", [], UndoMode.Checkpoint, null, null, "c-1", ["src/b.ts"]);
    const statusMoved: string = "The repository changed since the status the write is based on, so nothing ran. Read the status again.";
    const undoMoved: string = "Something the write changed has moved since, so undoing it would lose that change.";
    let undo: JsonValue | Error = GitFixtures.failure(FailureCode.Stale, null, statusMoved);
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commit": GitFixtures.failure(FailureCode.Stale), "git.undo": () => undo });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.commitAsync("Fix it");
    const afterCommit: number = context.callsOf("postNotificationAsync").length;
    const undid: boolean[] = [await state.undoEntryAsync(entry)];
    undo = GitFixtures.failure(FailureCode.Stale, null, undoMoved);
    undid.push(await state.undoEntryAsync(entry));
    undo = null;
    undid.push(await state.undoEntryAsync(entry));

    expect([afterCommit, undid, state.failure(), state.busy()]).toEqual([1, [false, false, true], null, false]);
    expect(context.callsOf("postNotificationAsync").slice(1))
      .toEqual([[GitFixtures.failedNotice("Undo", statusMoved)], [GitFixtures.failedNotice("Undo", undoMoved)]]);
  });

  it("gives no target and writes nothing between the change of repository and the read of the new one's status", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.push": null });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));

    chosen.set("/work/other");
    const target: unknown = state.target();
    const isPushed: boolean = await state.pushAsync();

    expect([target, isPushed, methods(context).filter(t => t === "git.push")]).toEqual([null, false, []]);
  });

  it("says so when the branch's upstream or the address it pushes to changed since Push was shown", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const status: GitStatus = GitFixtures.status([], new StatusUpstream("origin/main", 2, 0, false), {
      remote: new GitRemote("origin", "github.com", "example-owner/git", RemoteTransport.Https, undefined, "address")
    });
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": status.toJson(), "git.push": GitFixtures.failure(FailureCode.Stale, null, "The repository changed.") });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const isPushed: boolean = await state.pushAsync();

    expect([isPushed, context.callsOf("requestAsync").filter(t => t[0] === "git.push")])
      .toEqual([false, [["git.push", { folder, basedOn: "f1", seen: GitSeenRepository.withRemoteOf(status).toJson() }]]]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The repository changed.")]]);
  });

  it("writes nothing without a status or while another write runs", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let finish: () => void = () => undefined;
    const pending: Promise<JsonValue> = new Promise(resolve => finish = () => resolve(null));
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository) });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NotRepository);

    await state.pushAsync();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    await state.refreshAsync();
    context.answer("requestAsync", async method => method === "git.push" ? pending : GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() }, method));
    const first: Promise<boolean> = state.pushAsync();
    await state.pushAsync();
    finish();
    await first;

    expect(methods(context).filter(t => t === "git.push")).toHaveLength(1);
    expect(state.busy()).toBe(false);
  });

  it("loads the branches, and shows why it couldn't", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let answer: JsonValue | Error = GitFixtures.branches("main", ["main", "dev"]).toJson();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.branches": () => answer });
    const { state, chosen } = start(context);

    await state.loadBranchesAsync();
    const loaded: readonly string[] | undefined = state.branches()?.branches;
    answer = GitFixtures.failure(FailureCode.Git, GitCode.IndexLocked, "The index is locked.");
    await state.loadBranchesAsync();
    const refusal: string | undefined = state.failure()?.message;
    chosen.set(null);
    TestBed.tick();
    await state.loadBranchesAsync();

    expect([loaded, refusal]).toEqual([["main", "dev"], "The index is locked."]);
    expect(methods(context).filter(t => t === "git.branches")).toHaveLength(2);
  });

  it("drops a branch list, or the refusal to read one, that arrives after the folder changed, and a branch list a write superseded", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.branches", "git.push"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const forOld: Promise<void> = state.loadBranchesAsync();
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.branches", GitFixtures.branches("main", ["old"]).toJson());
    await forOld;
    const refusedForOld: Promise<void> = state.loadBranchesAsync();
    chosen.set(folder);
    TestBed.tick();
    await held.answerAsync("git.branches", GitFixtures.failure(FailureCode.Git, GitCode.IndexLocked, "The index is locked."));
    await refusedForOld;
    const afterSwitching: readonly unknown[] = [state.branches(), state.failure()];
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const superseded: Promise<void> = state.loadBranchesAsync();
    const push: Promise<boolean> = state.pushAsync();
    await held.answerAsync("git.push", null);
    await push;
    await held.answerAsync("git.branches", GitFixtures.branches("main", ["before the push"]).toJson());
    await superseded;

    expect(afterSwitching).toEqual([null, null]);
    expect(state.branches()).toBeNull();
  });

  it("reads how commits are signed with each status read and on window focus, keeps the last answer while a read runs, shows only the newest read's answer, logs why it couldn't, and reads nothing without a folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commitSigning"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    const ssh: GitCommitSigning = new GitCommitSigning(true, SigningFormat.Ssh);
    const off: GitCommitSigning = new GitCommitSigning(false, SigningFormat.OpenPgp);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const beforeAnswer: GitCommitSigning | null = state.commitSigning();
    await held.answerAsync("git.commitSigning", ssh.toJson());
    await GitFixtures.untilAsync(() => !Object.isNull(state.commitSigning()));
    const first: GitCommitSigning | null = state.commitSigning();

    const refreshed: Promise<void> = state.refreshAsync();
    await refreshed;
    const whileReading: GitCommitSigning | null = state.commitSigning();
    await held.answerAsync("git.commitSigning", off.toJson());
    await GitFixtures.untilAsync(() => state.commitSigning()?.signs === false);

    window.dispatchEvent(new Event("focus"));
    await held.answerAsync("git.commitSigning", GitFixtures.lost("unreadable"));
    await GitFixtures.loggedAsync(context, 1);
    const afterFailure: GitCommitSigning | null = state.commitSigning();

    const older: Promise<void> = state.loadSigningAsync();
    const newer: Promise<void> = state.loadSigningAsync();
    await held.answerAsync("git.commitSigning", ssh.toJson());
    await older;
    const afterOlder: GitCommitSigning | null = state.commitSigning();
    await held.answerAsync("git.commitSigning", ssh.toJson());
    await newer;
    const afterNewer: GitCommitSigning | null = state.commitSigning();

    chosen.set(null);
    TestBed.tick();
    const reads: number = methods(context).filter(t => t === "git.commitSigning").length;
    await state.loadSigningAsync();

    expect([beforeAnswer, first, whileReading, afterFailure, afterOlder, afterNewer, state.commitSigning()]).toEqual([null, ssh, ssh, off, off, ssh, null]);
    expect(context.callsOf("log")).toEqual([["The Git view couldn't read how commits are signed: unreadable"]]);
    expect([reads, methods(context).filter(t => t === "git.commitSigning").length]).toEqual([5, 5]);
  });

  it("rethrows a failure of the signing read that isn't the runtime's", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const broken: Error = new Error("broken");
    const off: GitCommitSigning = new GitCommitSigning(false, SigningFormat.OpenPgp);
    let breaking: boolean = false;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commitSigning": () => breaking ? broken : off.toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.commitSigning()));
    breaking = true;

    await expect(state.loadSigningAsync()).rejects.toBe(broken);
    expect(state.commitSigning()).toEqual(off);
  });

  it("reads the hooks a pull runs once per folder, logs why it couldn't, and drops an answer for a folder the view has left", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.pullHooks"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const forOld: Promise<void> = state.loadPullHooksAsync();
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.pullHooks", new GitHooks(["post-merge"]).toJson());
    await forOld;
    const dropped: readonly string[] | null = state.pullHooks();
    const refusedForOld: Promise<void> = state.loadPullHooksAsync();
    chosen.set(folder);
    TestBed.tick();
    await held.answerAsync("git.pullHooks", GitFixtures.lost("gone"));
    await refusedForOld;
    const logsAfterSwitching: readonly (readonly unknown[])[] = [...context.callsOf("log")];
    const loaded: Promise<void> = state.loadPullHooksAsync();
    await held.answerAsync("git.pullHooks", new GitHooks(["post-merge"]).toJson());
    await loaded;
    await state.loadPullHooksAsync();
    const shown: readonly string[] | null = state.pullHooks();
    chosen.set("/work/other");
    TestBed.tick();
    const failed: Promise<void> = state.loadPullHooksAsync();
    await held.answerAsync("git.pullHooks", GitFixtures.lost("unreadable"));
    await failed;
    chosen.set(null);
    TestBed.tick();
    await state.loadPullHooksAsync();

    expect([dropped, logsAfterSwitching, shown]).toEqual([null, [], ["post-merge"]]);
    expect(context.callsOf("log")).toEqual([["The Git view couldn't read the hooks a pull runs: unreadable"]]);
    expect(methods(context).filter(t => t === "git.pullHooks")).toHaveLength(4);
  });

  it("stays busy after a stage until the status read after it answers, so a Commit clicked as the stage ends waits for the status git left", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], { ...GitFixtures.watching, "git.stage": null, "git.commit": null });
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const staging: Promise<boolean> = state.stageAsync(["a.ts"]);
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    const whileReading: readonly unknown[] = [state.busy(), state.canCommit(), state.staged(), await state.commitAsync("Fix the header")];
    settle(GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" }).toJson());
    const isStaged: boolean = await staging;
    const committing: Promise<boolean> = state.commitAsync("Fix the header");
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "f3" }).toJson());
    const isCommitted: boolean = await committing;

    expect([whileReading, isStaged, isCommitted, state.busy()]).toEqual([[true, false, 1, false], true, true, false]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.commit")).toEqual([["git.commit", { folder, message: "Fix the header", basedOn: "f2" }]]);
    expect(context.callsOf("postNotificationAsync"))
      .toEqual([[GitFixtures.warnedNotice("Commit", "Git is still running Stage. Try again once it ends.")]]);
  });

  it("shows the status read after a stage though the change it made asks for another read meanwhile, so a Commit sends the status git left", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], { ...GitFixtures.watching, "git.stage": null, "git.commit": null });
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    const staged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const staging: Promise<boolean> = state.stageAsync(["a.ts"]);
    const settleRefresh: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    // The runtime's change after the stage asks, in a later turn, for a read while the stage's own read runs.
    await Promise.resolve();
    const changed: Promise<void> = state.refreshAsync();
    const settleChange: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    settleRefresh(staged.toJson());
    const isStaged: boolean = await staging;
    const afterStage: readonly unknown[] = [state.busy(), state.status()?.fingerprint];
    const committing: Promise<boolean> = state.commitAsync("Fix the header");
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "f3" }).toJson());
    const isCommitted: boolean = await committing;
    settleChange(staged.toJson());
    await changed;

    expect([isStaged, afterStage, isCommitted, state.status()?.fingerprint]).toEqual([true, [false, "f2"], true, "f3"]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.commit")).toEqual([["git.commit", { folder, message: "Fix the header", basedOn: "f2" }]]);
  });

  it("stays busy after a stage until the read again after a stale status read answers, so a Commit sends the status git left", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], { ...GitFixtures.watching, "git.stage": null, "git.commit": null });
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    const staged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const staging: Promise<boolean> = state.stageAsync(["a.ts"]);
    await held.answerAsync("git.status", GitFixtures.failure(FailureCode.Stale));
    const settleRetry: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    const whileRetrying: readonly unknown[] = [state.busy(), state.status()?.fingerprint];
    settleRetry(staged.toJson());
    const isStaged: boolean = await staging;
    const committing: Promise<boolean> = state.commitAsync("Fix the header");
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "f3" }).toJson());

    expect([whileRetrying, isStaged, await committing, state.status()?.fingerprint]).toEqual([[true, "f1"], true, true, "f3"]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.commit")).toEqual([["git.commit", { folder, message: "Fix the header", basedOn: "f2" }]]);
  });

  it("stays busy after a stage whose own read answers stale while a change asks for a later read, until that read answers", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], { ...GitFixtures.watching, "git.stage": null, "git.commit": null });
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    const staged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    let isSettled: boolean = false;
    const staging: Promise<boolean> = state.stageAsync(["a.ts"]).finally(() => {
      isSettled = true;
    });
    const settleOwn: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    // The runtime's change after the stage asks, in a later turn, for a read while the stage's own read runs.
    await Promise.resolve();
    const changed: Promise<void> = state.refreshAsync();
    const settleChange: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    settleOwn(GitFixtures.failure(FailureCode.Stale));
    await new Promise<void>(resolve => setTimeout(resolve));
    const whileChangeReads: readonly unknown[] = [isSettled, state.busy(), state.status()?.fingerprint];
    settleChange(staged.toJson());
    const isStaged: boolean = await staging;
    await changed;
    const committing: Promise<boolean> = state.commitAsync("Fix the header");
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "f3" }).toJson());

    expect([whileChangeReads, isStaged, await committing, state.status()?.fingerprint]).toEqual([[false, true, "f1"], true, true, "f3"]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.commit")).toEqual([["git.commit", { folder, message: "Fix the header", basedOn: "f2" }]]);
  });

  it("keeps the rows a stage moved when a read asked before the stage answers while it runs", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status", "git.stage"], GitFixtures.watching);
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const reading: Promise<void> = state.refreshAsync();
    const settleEarly: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    const staging: Promise<boolean> = state.stageAsync(["a.ts"]);
    const staged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" });
    const settleStage: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    settleEarly(unstaged.toJson());
    await reading;
    const duringStage: number = state.staged();
    settleStage(null);
    await held.answerAsync("git.status", staged.toJson());

    expect([duringStage, await staging, state.status()?.fingerprint]).toEqual([1, true, "f2"]);
  });

  it("drops the failure of a read asked before a stage, without waiting, and keeps the rows the stage moved", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status", "git.stage"], GitFixtures.watching);
    const { state } = start(context);
    const unstaged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f1" });
    await held.answerAsync("git.status", unstaged.toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const reading: Promise<void> = state.refreshAsync();
    const settleEarly: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    const staging: Promise<boolean> = state.stageAsync(["a.ts"]);
    const settleStage: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    settleEarly(GitFixtures.failure(FailureCode.Stale));
    await reading;
    const duringStage: readonly unknown[] = [state.busy(), state.staged(), state.failure()];
    settleStage(null);
    const staged: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { fingerprint: "f2" });
    await held.answerAsync("git.status", staged.toJson());

    expect([duringStage, await staging, state.status()?.fingerprint]).toEqual([[true, 1, null], true, "f2"]);
  });

  it("drops the answer to a read of the folder the view left, though the new folder's first read hasn't answered", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.status"], GitFixtures.watching);
    const { state, chosen } = start(context);
    await held.answerAsync("git.status", GitFixtures.status([], null, { fingerprint: "opened" }).toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const leaving: Promise<void> = state.refreshAsync();
    const settleLeft: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    chosen.set("/work/other");
    TestBed.tick();
    const settleOther: (answer: JsonValue | Error) => void = await held.nextAsync("git.status");
    settleLeft(GitFixtures.status([], null, { fingerprint: "left" }).toJson());
    await leaving;
    const whileOpening: readonly unknown[] = [state.phase(), state.status()];
    settleOther(GitFixtures.status([], null, { fingerprint: "other" }).toJson());
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    expect([whileOpening, state.status()?.fingerprint]).toEqual([[GitViewPhase.Loading, null], "other"]);
  });

  it("says, titled by the action tried, that Git is still running the write under way, naming it, and runs nothing more until it ends", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.push": null });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const commit: Promise<boolean> = state.commitAsync("Fix the header");
    const pushed: boolean = await state.pushAsync();
    await held.answerAsync("git.commit", null);
    await commit;
    const pushedAfter: boolean = await state.pushAsync();

    expect([pushed, pushedAfter, context.callsOf("requestAsync").filter(t => t[0] === "git.push").length, context.callsOf("postNotificationAsync")])
      .toEqual([false, true, 1, [[GitFixtures.warnedNotice("Push: project", "Git is still running Commit. Try again once it ends.")]]]);
  });

  it("names the repository of a write refused after the view left it, clears the typed message on a folder change, and keeps the new folder's message after an old commit", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.push", "git.commit"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const push: Promise<boolean> = state.pushAsync();
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.push", GitFixtures.failure(FailureCode.Git, GitCode.PushRejected, "The remote refused the push."));
    await push;
    const failureAfterSwitch: readonly unknown[] = [state.failure(), context.callsOf("postNotificationAsync")];
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    state.message.set("Fix the header");
    const commit: Promise<boolean> = state.commitAsync("Fix the header");
    chosen.set(folder);
    TestBed.tick();
    const messageAfterSwitch: string = state.message();
    state.message.set("Typed for this folder");
    await held.answerAsync("git.commit", null);
    await commit;

    expect([failureAfterSwitch, messageAfterSwitch, state.message()]).toEqual([[null, [[GitFixtures.failedNotice("Push: project", "The remote refused the push.")]]], "", "Typed for this folder"]);
  });

  it("reads the folder's leftover conflict markers and refuses the read without a folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.markerCheck": new GitMarkerCheck(["a.ts"]).toJson(), "git.status": GitFixtures.status([]).toJson() });
    const { state, chosen } = start(context);

    chosen.set(null);
    await expect(state.markerCheckAsync()).rejects.toThrow(StatusMissingException);
    chosen.set(folder);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    expect(await state.markerCheckAsync()).toEqual(new GitMarkerCheck(["a.ts"]));
  });

  it("reads a conflict of the folder, refuses one without a folder, and sends a resolution, a continue and an abort with the status's fingerprint", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const conflict: GitConflict = new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "o\n", "t\n", "m\n", "main", "feature", null, null, false, false);
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.conflict": conflict.toJson(), "git.resolveConflict": null, "git.continueOperation": null, "git.abortOperation": null,
      "git.skipOperation": null, "git.status": GitFixtures.status([], null, { fingerprint: "f9" }).toJson()
    });
    const { state, chosen } = start(context);

    chosen.set(null);
    await expect(state.conflictAsync("a.ts", state.target())).rejects.toThrow(StatusMissingException);
    chosen.set(folder);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    expect(await state.conflictAsync("a.ts", state.target())).toEqual(conflict);
    await state.resolveConflictAsync("a.ts", ConflictResolution.Text, "r\n", state.target());
    await state.continueOperationAsync();
    await state.abortOperationAsync();
    await state.skipOperationAsync();

    expect(context.callsOf("requestAsync").filter(t => !["git.status", "git.watch", "git.unwatch", "git.commitSigning"].includes(String(t[0])))).toEqual([
      ["git.conflict", { folder, path: "a.ts" }],
      ["git.resolveConflict", { folder, path: "a.ts", resolution: "Text", text: "r\n", basedOn: "f9" }],
      ["git.continueOperation", { folder, basedOn: "f9" }],
      ["git.abortOperation", { folder, basedOn: "f9" }],
      ["git.skipOperation", { folder, basedOn: "f9" }]
    ]);
  });

  it("includes the old path only for a staged rename in the inline diff", async () => {
    const context = new FakeWindowPartContext();
    const status = GitFixtures.status([
      new StatusEntry("new", undefined, "old", undefined, FileState.Renamed, FileState.Modified, null, null, null, null),
      new StatusEntry("copy", undefined, "source", undefined, FileState.Copied, FileState.Unmodified, null, null, null, null)
    ]);
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": status.toJson(), "git.diff": GitFixtures.diff("new", new FixtureLine(LineKind.Added, "x")).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    await state.diffAsync(DiffScopeKind.Staged, "new");
    await state.diffAsync(DiffScopeKind.Worktree, "new");
    await state.diffAsync(DiffScopeKind.Staged, "copy");

    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.diff").map(t => t[1])).toEqual([
      { folder, scope: { kind: "Staged" }, path: "new", originalPath: "old" },
      { folder, scope: { kind: "Worktree" }, path: "new" },
      { folder, scope: { kind: "Staged" }, path: "copy" }
    ]);
  });

  it("reads each file's diff once per status, scope and file, only that file, again after a failed read, and refuses one without a status", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let fails: boolean = true;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status().toJson(),
      "git.diff": () => fails ? GitFixtures.lost("no diff") : GitFixtures.diff("a.ts", new FixtureLine(LineKind.Added, "x")).toJson()
    });
    const { state } = start(context);

    await expect(state.diffAsync(DiffScopeKind.Worktree, "a.ts")).rejects.toThrow(StatusMissingException);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    await expect(state.diffAsync(DiffScopeKind.Worktree, "a.ts")).rejects.toThrow("no diff");
    fails = false;
    const worktree: Promise<GitDiff> = state.diffAsync(DiffScopeKind.Worktree, "a.ts");
    await worktree;
    const again: Promise<GitDiff> = state.diffAsync(DiffScopeKind.Worktree, "a.ts");
    const [other, staged]: readonly Promise<GitDiff>[] = [state.diffAsync(DiffScopeKind.Worktree, "b.ts"), state.diffAsync(DiffScopeKind.Staged, "a.ts")];
    await Promise.all([other, staged]);

    expect([again === worktree, other === worktree, staged === worktree]).toEqual([true, false, false]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.diff").map(t => t[1])).toEqual([
      { folder, scope: { kind: "Worktree" }, path: "a.ts" }, { folder, scope: { kind: "Worktree" }, path: "a.ts" },
      { folder, scope: { kind: "Worktree" }, path: "b.ts" }, { folder, scope: { kind: "Staged" }, path: "a.ts" }]);
  });

  it("switches nothing without a folder, and turns amending on without reading while there is no last commit", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository) });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.NotRepository);

    await state.setAmendingAsync(true);
    const amending: boolean = state.amending();
    chosen.set(null);
    TestBed.tick();
    await state.switchBranchAsync("main");

    expect([amending, methods(context).filter(t => t === "git.commitMessage" || t === "git.switchBranch")]).toEqual([true, []]);
  });

  it("empties an untouched field until the last commit's message is read, keeps a message typed meanwhile, and leaves out a message read for an earlier amend", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const head = "0123456789abcdef0123456789abcdef01234567";
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commitMessage"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    onTestFinished(GitCommitPrefixes.provide(context, { prefixFor: () => "AB#1 " }));
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    TestBed.tick();
    const answerOf = (message: string): JsonValue => new GitCommitMessage(head, message).toJson();

    const first: Promise<void> = state.setAmendingAsync(true);
    const waiting: readonly unknown[] = [state.message(), state.canCommit()];
    const settleFirst: (answer: JsonValue | Error) => void = await held.nextAsync("git.commitMessage");
    await state.setAmendingAsync(false);
    const off: string = state.message();
    const second: Promise<void> = state.setAmendingAsync(true);
    settleFirst(answerOf("Earlier"));
    await first;
    const stillWaiting: string = state.message();
    await held.answerAsync("git.commitMessage", answerOf("Start\n\nWhy"));
    await second;
    const filled: readonly unknown[] = [state.message(), state.canCommit()];
    await state.setAmendingAsync(false);
    const third: Promise<void> = state.setAmendingAsync(true);
    state.message.set("Typed");
    await held.answerAsync("git.commitMessage", answerOf("Start"));
    await third;

    expect([waiting, off, stillWaiting, filled, state.message()]).toEqual([["", false], "AB#1 ", "", ["Start\n\nWhy", true], "Typed"]);
  });

  it("says why the last commit's message can't be read, only while it still amends, and reports a read failing outside Git", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commitMessage"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    const handled: WritableSignal<string[]> = signal<string[]>([]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.update(t => [...t, String(error)]));

    const refused: Promise<void> = state.setAmendingAsync(true);
    await held.answerAsync("git.commitMessage", GitFixtures.failure(FailureCode.TooLarge, null, "Too long."));
    await refused;
    const ended: Promise<void> = state.setAmendingAsync(true);
    await state.setAmendingAsync(false);
    await held.answerAsync("git.commitMessage", GitFixtures.failure(FailureCode.Git));
    await ended;
    const broken: Promise<void> = state.setAmendingAsync(true);
    await held.answerAsync("git.commitMessage", new Error("read broke"));
    await broken;

    expect([state.message(), state.canCommit(), handled()]).toEqual(["", false, ["Error: read broke"]]);
    expect(context.callsOf("postNotificationAsync").map(t => t[0])).toEqual([GitFixtures.warnedNotice("Amend commit", "Too long.")]);
  });

  it("starts an empty message with a host's prefix for the branch, swaps an untouched prefix when the branch changes, and keeps typed text", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let branch: string | null = "feature/7521";
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": () => GitFixtures.status([], null, { branch }).toJson() });
    onTestFinished(GitCommitPrefixes.provide(context, { prefixFor: (_folder, name) => name === "main" ? null : `AB#${name.slice(8)} ` }));
    const { state } = start(context);
    const nextAsync = async (name: string | null): Promise<string> => {
      branch = name;
      await state.refreshAsync();
      TestBed.tick();
      return state.message();
    };
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    TestBed.tick();

    const filled: string = state.message();
    const swapped: string = await nextAsync("feature/7530");
    const emptied: string = await nextAsync("main");
    const refilled: string = await nextAsync("feature/7521");
    const detached: string = await nextAsync(null);
    state.message.set("Typed");
    const kept: string = await nextAsync("feature/7530");

    expect([filled, swapped, emptied, refilled, detached, kept]).toEqual(["AB#7521 ", "AB#7530 ", "", "AB#7521 ", "", "Typed"]);
  });

  it("leaves a cleared message empty until a commit or amending turned off fills it again, and amends over an untouched prefix while keeping it through a branch change", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let branch: string = "first";
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": () => GitFixtures.status([], null, { branch }).toJson(), "git.commit": null,
      "git.commitMessage": new GitCommitMessage("0123456789abcdef0123456789abcdef01234567", "Start").toJson()
    });
    onTestFinished(GitCommitPrefixes.provide(context, { prefixFor: (_folder, name) => `${name}: ` }));
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    TestBed.tick();

    state.message.set("");
    TestBed.tick();
    const cleared: string = state.message();
    await state.commitAsync("Fix it");
    const committed: string = state.message();
    await state.setAmendingAsync(true);
    const amended: string = state.message();
    branch = "second";
    await state.refreshAsync();
    TestBed.tick();
    const keptAmending: string = state.message();
    await state.setAmendingAsync(false);

    expect([cleared, committed, amended, keptAmending, state.message()]).toEqual(["", "first: ", "Start", "Start", "second: "]);
  });

  it("words an error by git's message, an error's message, or the value itself", () => {
    expect([
      GitViewStateService.messageOf(GitFixtures.failure(FailureCode.Git, null, "Git refused.")), GitViewStateService.messageOf(new Error("lost")),
      GitViewStateService.messageOf("gone")
    ]).toEqual(["Git refused.", "lost", "gone"]);
  });

  it("stages nothing and moves no row before the status is read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.stage": null });
    const { state } = start(context);

    const staged: boolean = await state.stageAsync(["a.ts"]);
    const stages: number = context.callsOf("requestAsync").filter(t => t[0] === "git.stage").length;
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));

    expect([staged, stages, state.status()?.entries.map(t => t.worktree)]).toEqual([false, 0, [FileState.Modified]]);
  });

  it("takes what a write in another repository is based on from a status read for it, which changes nothing shown, and passes on a fault that is no refusal", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let other: JsonValue | Error = GitFixtures.status([], null, { fingerprint: "o1" }).toJson();
    context.answer("requestAsync", async (method, params) => {
      const answer: JsonValue | Error = method !== "git.status" ? null : params instanceof Object && "folder" in params && params["folder"] === "/other" ? other
        : GitFixtures.status().toJson();
      if (answer instanceof Error)
        throw answer;
      return answer;
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));

    const target: GitWriteTarget | null = await state.targetInAsync("/other", "Stage");
    other = new TypeError("lost");

    await expect(state.targetInAsync("/other", "Stage")).rejects.toThrow("lost");
    expect([target?.folder, target?.basedOn, state.folder(), state.status()?.fingerprint, context.callsOf("postNotificationAsync")]).toEqual(["/other", "o1", folder, "f1", []]);
  });

  it("moves no row for a stage based on an older status than the one shown", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.stage"], {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));
    const older: GitWriteTarget = new GitWriteTarget(folder, GitFixtures.status([], null, { fingerprint: "f0" }));

    const staging: Promise<boolean> = state.moveFileAsync("a.ts", false, new GitShownFile("a\n", false), null, older);
    const answer: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    const shown: readonly unknown[] | undefined = state.status()?.entries.map(t => t.worktree);
    answer(null);

    expect([await staging, shown, context.callsOf("requestAsync").filter(t => t[0] === "git.stage").map(t => Object(t[1]).basedOn)])
      .toEqual([true, [FileState.Modified], ["f0"]]);
  });

  it("counts no files before the status is read, then the conflicted and staged files", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const status = GitFixtures.status([
      GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
      GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)
    ], null, { operation: new GitOperation(OperationKind.Merge, "main", null) });
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": status.toJson() });
    const { state } = start(context);

    const before: readonly number[] = [state.conflicts(), state.staged()];
    await GitFixtures.untilAsync(() => !Object.isNull(state.status()));

    expect([before, [state.conflicts(), state.staged()]]).toEqual([[0, 0], [1, 1]]);
  });

  it("does not push after a commit when the refreshed branch, upstream, remote or head differs or the commit has no recorded result", async () => {
    const context = new FakeWindowPartContext();
    const id = "89abcdef0123456789abcdef0123456789abcdef";
    const upstream = new StatusUpstream("origin/main", 1, 0, false, id);
    const remote = new GitRemote("origin", "github.com", "example-owner/site", RemoteTransport.Https, undefined, "l1");
    const other = new GitRemote("origin", "github.com", "example-owner/other", RemoteTransport.Https, undefined, "l2");
    const initial = GitFixtures.status([], upstream, { remote });
    let status = initial;
    let committed: string | null = id;
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.commit": () => committed, "git.push": null, "git.status": () => status.toJson() });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    for (const next of [
      { status: GitFixtures.status([], upstream, { branch: "other", head: id, remote }), committed: id },
      { status: GitFixtures.status([], new StatusUpstream("other/main", 1, 0, false, id), { head: id, remote }), committed: id },
      { status: GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false, initial.head), { head: id, remote }), committed: id },
      { status: GitFixtures.status([], upstream, { head: id, remote: other }), committed: id },
      { status: initial, committed: initial.head },
      { status: initial, committed: id },
      { status: GitFixtures.status([], upstream, { head: id, remote }), committed: null }
    ]) {
      state.status.set(initial);
      status = next.status;
      committed = next.committed;
      await state.commitAndPushAsync("Fix one");
    }
    expect(methods(context).filter(t => t === "git.push")).toEqual([]);
    expect(context.callsOf("postNotificationAsync")).toHaveLength(7);
  });

  it("posts a push refused as behind with a Force push action leasing the upstream's commit the status read, other push failures with none, and force pushes with that commit", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const id: string = "89abcdef0123456789abcdef0123456789abcdef";
    const behind: Error = GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The branch is behind its upstream.");
    let push: JsonValue | Error = behind;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.push": () => push, "git.forcePush": null,
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, id), { fingerprint: "f9", remote }).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const pushed: boolean[] = [await state.pushAsync()];
    push = GitFixtures.failure(FailureCode.Git, GitCode.PushRejected, "The remote refused the push.");
    pushed.push(await state.pushAsync());
    push = GitFixtures.lost("The runtime stopped.");
    pushed.push(await state.pushAsync());
    const isForced: boolean = await state.forcePushAsync(new GitForcePushOffer(folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f9", "to"));
    const forcePush: NotificationAction = new NotificationAction("Force push\u2026",
      new CommandRun(QualifiedName.parse("git.forcePushChanges"), new GitForcePushOffer(folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f9", "to").toJson()));

    expect([pushed, isForced, state.failure()]).toEqual([[false, false, false], true, null]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The branch is behind its upstream.", [forcePush])],
      [GitFixtures.failedNotice("Push: project", "The remote refused the push.")], [GitFixtures.failedNotice("Push: project", "The runtime stopped.")]]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.forcePush")).toEqual([["git.forcePush", { folder, expected: id, basedOn: "f9", destination: "to" }]]);
  });

  it("posts a Fetch action, never a Force push, when the remote refused a push for commits the last fetch hadn't seen", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.fetch": null, "git.push": GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The remote has commits this branch doesn't."),
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false, "89abcdef0123456789abcdef0123456789abcdef"), { fingerprint: "f9" }).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.pushAsync();
    const isFetched: boolean = await state.fetchAsync();

    expect(isFetched).toBe(true);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The remote has commits this branch doesn't.",
      [new NotificationAction("Fetch", new CommandRun(QualifiedName.parse("git.fetchChanges"), { folder: GitFixtures.folder }))])]]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.fetch")).toEqual([["git.fetch", { folder, basedOn: "f9" }]]);
  });

  it("offers a Fetch, not a Force push, when where the refused push would have gone can't be read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.push": behind, "git.pushDestination": GitFixtures.failure(FailureCode.TimedOut),
      "git.status": GitFixtures.status([], isBehind, { remote }).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.pushAsync();

    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The branch is behind its upstream.",
      [new NotificationAction("Fetch", new CommandRun(QualifiedName.parse("git.fetchChanges"), { folder }))])]]);
  });

  it("carries where the refused push would have gone into the force push, and says so when the runtime refuses it since that changed meanwhile", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let destination: string = "first";
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.push": behind, "git.pushDestination": () => new GitPushDestination(destination).toJson(),
      "git.forcePush": GitFixtures.failure(FailureCode.Stale, null, "The address this repository pushes to changed."),
      "git.status": GitFixtures.status([], isBehind, { remote }).toJson()
    });
    const { state } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.pushAsync();
    destination = "second";
    const offer: GitForcePushOffer = new GitForcePushOffer(folder, "main", "origin/main", "0".repeat(40), "0123456789abcdef0123456789abcdef01234567", "f1", "first");
    const isForced: boolean = await state.forcePushAsync(offer);

    expect([isForced, context.callsOf("requestAsync").filter(t => t[0] === "git.forcePush").map(t => t[1])])
      .toEqual([false, [{ folder, expected: "0".repeat(40), basedOn: "f1", destination: "first" }]]);
    expect(context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Push: project", "The branch is behind its upstream.",
      [new NotificationAction("Force push\u2026", new CommandRun(QualifiedName.parse("git.forcePushChanges"), offer.toJson()))])],
    [GitFixtures.failedNotice("Force push", "The address this repository pushes to changed.")]]);
  });

  it("leases the force push for the folder the push ran in, also when its refusal arrives after the view left that folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const upstream: StatusUpstream = new StatusUpstream("origin/main", 1, 2, false, "89abcdef0123456789abcdef0123456789abcdef");
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.push"], { ...GitFixtures.watching, "git.status": GitFixtures.status([], upstream, { remote }).toJson() });
    const behind: Error = GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The branch is behind its upstream.");
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const left: Promise<boolean> = state.pushAsync();
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.push", behind);
    await left;
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);
    const push: Promise<boolean> = state.pushAsync();
    await held.answerAsync("git.push", behind);
    await push;
    const noticeOf = (title: string, ranIn: string): unknown => GitFixtures.failedNotice(title, "The branch is behind its upstream.",
      [new NotificationAction("Force push\u2026", new CommandRun(QualifiedName.parse("git.forcePushChanges"),
        new GitForcePushOffer(ranIn, "main", "origin/main", "89abcdef0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson()))]);

    expect(context.callsOf("postNotificationAsync")).toEqual([[noticeOf("Push: project", folder)], [noticeOf("Push: other", "/work/other")]]);
  });

  it("lists every write the journal keeps newest first, keeps the list when the journal can't be read, drops it for another folder, and undoes one by its id", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const tree: string = "0123456789abcdef0123456789abcdef01234567";
    const entryOf = (id: string): GitJournalEntry => new GitJournalEntry(id, "git.stage", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Index, tree, tree);
    const entries: readonly GitJournalEntry[] = Array.from({ length: 22 }, (_, index) => entryOf(String(index + 1)));
    let journal: JsonValue | Error = new GitJournal(entries).toJson();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.journal": () => journal, "git.undo": null, "git.status": GitFixtures.status([], null, { fingerprint: "f9" }).toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    await state.readRecentActionsAsync();
    const listed: readonly string[] = state.recentActions().map(t => t.id);
    journal = GitFixtures.failure(FailureCode.Unavailable);
    await state.readRecentActionsAsync();
    const kept: number = state.recentActions().length;
    await state.undoEntryAsync(entryOf("5"));
    chosen.set("/work/other");
    TestBed.tick();
    const dropped: number = state.recentActions().length;
    chosen.set(null);
    TestBed.tick();
    await state.readRecentActionsAsync();

    expect(listed).toEqual(["22", "21", "20", "19", "18", "17", "16", "15", "14", "13", "12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "1"]);
    expect([kept, dropped, state.recentActions()]).toEqual([22, 0, []]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.undo")).toEqual([["git.undo", { folder, id: "5", basedOn: "f9", progress: expect.any(String) }]]);
    expect(methods(context).filter(t => t === "git.journal")).toHaveLength(2);
  });

  it("drops a list of recent actions that arrives after the view left the folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const entry: GitJournalEntry = new GitJournalEntry("1", "git.push", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.None, null, null, null, []);
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.journal"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { state, chosen } = start(context);
    await GitFixtures.untilAsync(() => state.phase() === GitViewPhase.Ready);

    const read: Promise<void> = state.readRecentActionsAsync();
    chosen.set("/work/other");
    TestBed.tick();
    await held.answerAsync("git.journal", new GitJournal([entry]).toJson());
    await read;

    expect(state.recentActions()).toEqual([]);
  });

  it("keeps the failed command with a read's failure", async () => {
    const answers: Readonly<Record<string, JsonValue | Error>> = { ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Git, null, "Git couldn't read the repository.", null, "c1") };
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, answers);
    const { state } = start(context);
    await GitFixtures.untilAsync(() => !Object.isNull(state.failure()));

    expect([state.failure(), state.readFailure()].map(t => [t?.message, t?.folder, t?.commandId]))
      .toEqual([["Git couldn't read the repository.", GitFixtures.folder, "c1"], ["Git couldn't read the repository.", GitFixtures.folder, "c1"]]);
  });
});
