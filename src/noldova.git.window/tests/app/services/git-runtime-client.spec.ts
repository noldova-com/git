/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { LineChange } from "@noldova/code.editor.diff";
import type { JsonValue } from "@noldova/context.json";
import {
  ClonePhase, ConflictKind, ConflictResolution, DiffHunk, DiffLine, DiffScope, DiffScopeKind, FailureCode, FileState, GitAvatar, GitBranches,
  GitBranchTip, GitBranchTrack, GitCloneProgress, GitCommitPath, GitCommitPaths, GitCommitSigning, GitConflict, GitDiff, GitFailure, GitFileTexts, GitHooks,
  GitJournal, GitMarkerCheck, GitPrediction, GitPushDestination, GitRebaseCheck, GitRebaseCommit, GitRebasePlan, GitRebaseStepCheck, GitRemoteTracks, GitRepositoryScan,
  GitStageProgress, GitStatus, GitStatusEntries, GitStatusEntriesParams, GitTag, GitUndoProgress, LineKind, OperationKind, PredictionAction,
  PredictionOutcome, RebaseAction, RebaseCheckOutcome, RebaseStep, ScanEnd, SigningFormat
} from "@noldova/git.protocol";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it, onTestFinished, vi, type MockInstance } from "vitest";

import { RequestTooLargeException } from "../../../src/app/exceptions/request-too-large.exception.ts";
import { GitShownChange } from "../../../src/app/models/git-shown-change.ts";
import { GitRuntimeClient } from "../../../src/app/services/git-runtime-client.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { PageVisibility } from "../../fixtures/page-visibility.fixture.ts";

class DetailedError extends Error {
  public readonly details: unknown;

  public constructor(details: unknown) {
    super("refused");
    this.details = details;
  }
}

describe("GitRuntimeClient", () => {
  const folder: string = "/work/project";

  it("refuses a stage, unstage or discard whose request would pass the frame, sending nothing, and sends one that fits it", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.stage": null, "git.unstage": null, "git.discard": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const escaped: readonly string[] = Array.from({ length: 20_000 }, (_, index) => `${index}`.padStart(260, "\u0001"));
    const wide: readonly string[] = Array.from({ length: 20_000 }, (_, index) => `${index}`.padStart(260, "\u0800"));
    const refused = { name: "RequestTooLargeException", message: "These files' names are too long to send together. Choose fewer files." };

    await expect(client.stageAsync("/work/site", escaped, "f1")).rejects.toMatchObject(refused);
    await expect(client.unstageAsync("/work/site", escaped, "f1")).rejects.toMatchObject(refused);
    await expect(client.discardAsync("/work/site", escaped, "f1")).rejects.toMatchObject(refused);
    await client.stageAsync("/work/site", wide, "f1");

    expect([GitRuntimeClient.isFailure(new RequestTooLargeException()), context.callsOf("requestAsync").map(t => t[0])]).toEqual([true, ["git.stage"]]);
  });

  it("reads the remote branches' counts against HEAD, and parses the answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const tracks: GitRemoteTracks = new GitRemoteTracks([new GitBranchTrack("origin/main", 1, 2)]);
    GitFixtures.answerWith(context, { "git.remoteTracks": tracks.toJson() });

    expect(await new GitRuntimeClient(context).remoteTracksAsync(folder)).toEqual(tracks);
    expect(context.callsOf("requestAsync")).toEqual([["git.remoteTracks", { folder }]]);
  });

  it("reads the paths each commit of a page of the graph changed, and parses the answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const paths: GitCommitPaths = new GitCommitPaths([new GitCommitPath("0123456789abcdef0123456789abcdef01234567", ["src/a.ts"])]);
    GitFixtures.answerWith(context, { "git.commitPaths": paths.toJson() });

    expect(await new GitRuntimeClient(context).commitPathsAsync(folder, 200, 400)).toEqual(paths);
    expect(context.callsOf("requestAsync")).toEqual([["git.commitPaths", { folder, limit: 200, skip: 400 }]]);
  });

  it("reads how the folder's repository signs commits, and parses the answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const signing: GitCommitSigning = new GitCommitSigning(true, SigningFormat.Ssh);
    GitFixtures.answerWith(context, { "git.commitSigning": signing.toJson() });

    expect(await new GitRuntimeClient(context).commitSigningAsync(folder)).toEqual(signing);
    expect(context.callsOf("requestAsync")).toEqual([["git.commitSigning", { folder }]]);
  });

  it("reads the status, branches and a diff of the folder, and parses each answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const status: GitStatus = new GitStatus("main", null, null, [], false, "f1", null, null);
    const branches: GitBranches = new GitBranches("main", ["main"], [], []);
    const diff: GitDiff = new GitDiff([], 0, 0, false);
    const hooks: GitHooks = new GitHooks(["post-merge"]);
    GitFixtures.answerWith(context, { "git.status": status.toJson(), "git.branches": branches.toJson(), "git.diff": diff.toJson(), "git.pullHooks": hooks.toJson(), "git.pushDestination": { id: "to" } });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    expect(await client.statusAsync(folder)).toEqual(status);
    expect(await client.statusAsync(folder, true)).toEqual(status);
    expect(await client.branchesAsync(folder)).toEqual(branches);
    expect(await client.diffAsync(folder, new DiffScope(DiffScopeKind.Staged))).toEqual(diff);
    expect(await client.pullHooksAsync(folder)).toEqual(hooks);
    expect(await client.pushDestinationAsync(folder, "origin")).toEqual(new GitPushDestination("to"));
    expect(context.callsOf("requestAsync")).toEqual([
      ["git.status", { folder, counted: false }],
      ["git.status", { folder }],
      ["git.branches", { folder }],
      ["git.diff", { folder, scope: { kind: "Staged" } }],
      ["git.pullHooks", { folder }],
      ["git.pushDestination", { folder, remote: "origin" }]
    ]);
  });

  it("reads a status that comes in pages page by page with its fingerprint, from the count it holds, and puts the pages together", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const entries = ["a.ts", "b.ts", "c.ts", "d.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified));
    const pages: GitStatusEntries[] = [new GitStatusEntries(entries.slice(2, 3), true), new GitStatusEntries(entries.slice(3), false)];
    GitFixtures.answerWith(context, {
      "git.status": new GitStatus("main", null, null, entries.slice(0, 2), true, "f2", null, null, 1, null, true).toJson(),
      "git.statusEntries": () => pages.shift()?.toJson() ?? new Error("No page is left.")
    });

    expect(await new GitRuntimeClient(context).statusAsync(folder)).toEqual(new GitStatus("main", null, null, entries, true, "f2", null, null, 1, null));
    expect(context.callsOf("requestAsync")).toEqual([
      ["git.status", { folder, counted: false }],
      ["git.statusEntries", { folder, fingerprint: "f2", skip: 2 }],
      ["git.statusEntries", { folder, fingerprint: "f2", skip: 3 }]
    ]);
  });

  it("reads the status again when its pages moved, up to three reads, then fails as the last did, and fails at once on any other failure", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const entry = GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified);
    const plain: GitStatus = new GitStatus("main", null, null, [entry], false, "f2", null, null);
    const statuses: GitStatus[] = ["f1", "f2", "f3", "f4", "f5", "f6"].map(t => new GitStatus("main", null, null, [entry], false, t, null, null, 0, null, true));
    statuses.splice(1, 1, plain);
    const failures: Error[] = [...Array.from({ length: 4 }, () => GitFixtures.failure(FailureCode.Stale)), GitFixtures.failure(FailureCode.Git)];
    const [, , , last, other] = failures;
    GitFixtures.answerWith(context, {
      "git.status": () => statuses.shift()?.toJson() ?? new Error("No status is left."),
      "git.statusEntries": () => failures.shift() ?? new Error("No failure is left.")
    });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    expect(await client.statusAsync(folder)).toEqual(plain);
    await expect(client.statusAsync(folder)).rejects.toBe(last);
    await expect(client.statusAsync(folder)).rejects.toBe(other);
    expect(context.callsOf("requestAsync").map(t => t[0] === "git.status" ? "status" : `page of ${GitStatusEntriesParams.fromJson(t[1]).fingerprint}`)).toEqual([
      "status", "page of f1", "status",
      "status", "page of f3", "status", "page of f4", "status", "page of f5",
      "status", "page of f6"]);
  });

  it("shares one read among the reads of a folder asked for in the same turn, counted apart from uncounted, and reads again in a later turn", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let reads: number = 0;
    GitFixtures.answerWith(context, { "git.status": () => new GitStatus("main", null, null, [], false, `f${++reads}`, null, null).toJson() });
    const first: GitRuntimeClient = new GitRuntimeClient(context);
    const second: GitRuntimeClient = new GitRuntimeClient(context);

    const turn: readonly Promise<GitStatus>[] = [first.statusAsync(folder), second.statusAsync(folder), first.statusAsync(folder, true), second.statusAsync("/work/other")];
    const shared: boolean = turn[0] === turn[1];
    const fingerprints: readonly string[] = (await Promise.all(turn)).map(t => t.fingerprint);
    const later: string = (await second.statusAsync(folder)).fingerprint;

    expect([shared, fingerprints.length, new Set(fingerprints.slice(1)).size, later]).toEqual([true, 4, 3, "f4"]);
    expect(context.callsOf("requestAsync").map(t => t[1])).toEqual([{ folder, counted: false }, { folder }, { folder: "/work/other", counted: false }, { folder, counted: false }]);
  });

  it("reads an author's picture by their email, and parses the answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.avatar": { image: "data:image/png;base64,QQ==" } });

    expect(await new GitRuntimeClient(context).avatarAsync("kim@example.com")).toEqual(new GitAvatar("data:image/png;base64,QQ=="));
    expect(context.callsOf("requestAsync")).toEqual([["git.avatar", { email: "kim@example.com" }]]);
  });

  it("looks for the repositories in a chosen folder's subfolders, and parses the answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.scanRepositories": { end: "Complete", repositories: ["/work/site"] } });

    expect(await new GitRuntimeClient(context).scanRepositoriesAsync("/work")).toEqual(new GitRepositoryScan(ScanEnd.Complete, ["/work/site"]));
    expect(context.callsOf("requestAsync")).toEqual([["git.scanRepositories", { folder: "/work" }]]);
  });

  it("clones with the dialog's progress id, cancels that clone, and starts a repository in a folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.clone": null, "git.cancelClone": null, "git.init": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    await client.cloneAsync("https://github.com/team/site.git", "/work/site", "c1");
    await client.cancelCloneAsync("c1");
    await client.initAsync("/work/fresh");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.clone", { url: "https://github.com/team/site.git", folder: "/work/site", progress: "c1" }],
      ["git.cancelClone", { progress: "c1" }],
      ["git.init", { folder: "/work/fresh" }]
    ]);
  });

  it("passes each clone's progress to the listener until it stops listening, and logs a payload it can't read", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const heard: GitCloneProgress[] = [];
    const stop: () => void = new GitRuntimeClient(context).onCloneProgress(t => heard.push(t));

    context.raiseEvent("git.cloneProgress", { progress: "c1", phase: "Receiving", percent: 45 });
    context.raiseEvent("git.cloneProgress", { progress: "c1", phase: "Receiving", percent: 101 });
    stop();
    context.raiseEvent("git.cloneProgress", { progress: "c1", phase: "Resolving", percent: 10 });

    expect([heard, context.activeCallsOf("onEvent")]).toEqual([[new GitCloneProgress("c1", ClonePhase.Receiving, 45)], []]);
    expect(context.callsOf("log")).toHaveLength(1);
    expect(String(context.callsOf("log")[0]?.[0])).toMatch(/^The Clone dialog ignored a progress event it could not read: ProtocolFieldException: The field \$\.percent /u);
  });

  it("lets an error other than an unreadable payload through a progress event", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new GitRuntimeClient(context).onCloneProgress(() => undefined);
    const payload: JsonValue = {
      get progress(): string {
        throw new RangeError("broken double");
      }
    };

    expect(() => context.raiseEvent("git.cloneProgress", payload)).toThrow(RangeError);
    expect(context.callsOf("log")).toEqual([]);
  });

  it("undoes with the view's progress id, cancels that undo, and tells a runtime cancel from any other failure", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.undo": null, "git.cancelUndo": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    await client.undoAsync("/work/site", "7", "f1", "u1");
    await client.cancelUndoAsync("u1");

    expect(context.callsOf("requestAsync")).toEqual([["git.undo", { folder: "/work/site", id: "7", basedOn: "f1", progress: "u1" }], ["git.cancelUndo", { progress: "u1" }]]);
    expect([new RuntimeRequestException(DesktopCode.Cancelled, "Cancelled."), new RuntimeRequestException(DesktopCode.Unavailable, "Gone."), new Error("Cancelled.")]
      .map(t => GitRuntimeClient.isCancelled(t))).toEqual([true, false, false]);
  });

  it("passes each stage's progress id on, cancels by it, passes its progress to the listener until it stops listening, logs a payload it can't read, and lets any other error through",
    async () => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      context.answer("requestAsync", () => Promise.resolve(null));
      const client: GitRuntimeClient = new GitRuntimeClient(context);
      const heard: GitStageProgress[] = [];
      const stop: () => void = client.onStageProgress(t => heard.push(t));
      const broken: JsonValue = {
        get progress(): string {
          throw new RangeError("broken double");
        }
      };

      await client.stageAsync("/work/site", ["a.txt"], "f1", "s1");
      await client.stageAllAsync("/work/site", "f2", "s2");
      await client.cancelStageAsync("s2");
      context.raiseEvent("git.stageProgress", { progress: "s1", done: 1, total: 2 });
      context.raiseEvent("git.stageProgress", { progress: "s1", done: 3, total: 2 });
      expect(() => context.raiseEvent("git.stageProgress", broken)).toThrow(RangeError);
      stop();
      context.raiseEvent("git.stageProgress", { progress: "s1", done: 2, total: 2 });

      expect(context.callsOf("requestAsync")).toEqual([["git.stage", { folder: "/work/site", paths: ["a.txt"], basedOn: "f1", progress: "s1" }],
        ["git.stage", { folder: "/work/site", paths: [], basedOn: "f2", all: true, progress: "s2" }], ["git.cancelStage", { progress: "s2" }]]);
      expect([heard, context.activeCallsOf("onEvent")]).toEqual([[new GitStageProgress("s1", 1, 2)], []]);
      expect(context.callsOf("log")).toHaveLength(1);
      expect(String(context.callsOf("log")[0]?.[0])).toMatch(/^The Git view ignored a stage's progress event it could not read: /u);
    });

  it("passes each undo's progress to the listener until it stops listening, logs a payload it can't read, and lets any other error through", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const heard: GitUndoProgress[] = [];
    const stop: () => void = new GitRuntimeClient(context).onUndoProgress(t => heard.push(t));
    const broken: JsonValue = {
      get progress(): string {
        throw new RangeError("broken double");
      }
    };

    context.raiseEvent("git.undoProgress", { progress: "u1" });
    context.raiseEvent("git.undoProgress", { progress: "" });
    expect(() => context.raiseEvent("git.undoProgress", broken)).toThrow(RangeError);
    stop();
    context.raiseEvent("git.undoProgress", { progress: "u2" });

    expect([heard, context.activeCallsOf("onEvent")]).toEqual([[new GitUndoProgress("u1")], []]);
    expect(context.callsOf("log")).toHaveLength(1);
    expect(String(context.callsOf("log")[0]?.[0])).toMatch(/^The Git view ignored an undo's progress event it could not read: ProtocolFieldException: The field \$\.progress /u);
  });

  it("sends a branch's rename and delete and a tag's create and delete with the fingerprint each was based on, and the commit it was shown at where there is one", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.renameBranch": null, "git.deleteBranch": null, "git.createTag": null, "git.deleteTag": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const id: string = "0123456789abcdef0123456789abcdef01234567";

    await client.renameBranchAsync(folder, "old", "new", "f1", id);
    await client.deleteBranchAsync(folder, "done", "f2", null);
    await client.createTagAsync(folder, "v1", id, "f3");
    await client.deleteTagAsync(folder, new GitTag("v1", id, undefined, "b".repeat(40)), "f4");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.renameBranch", { folder, name: "old", newName: "new", basedOn: "f1", commit: id }],
      ["git.deleteBranch", { folder, name: "done", basedOn: "f2" }],
      ["git.createTag", { folder, name: "v1", id, basedOn: "f3" }],
      ["git.deleteTag", { folder, name: "v1", basedOn: "f4", commit: id, object: "b".repeat(40) }]
    ]);
  });

  it("switches to a listed branch at the commit it was listed with, and to the remote's branch that was chosen when the list has no local one of the name", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.switchBranch": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const id: string = "0123456789abcdef0123456789abcdef01234567";
    const listed: GitBranches = new GitBranches("main", ["listed", "main"], ["origin", "second"], ["origin/elsewhere", "second/elsewhere", "second/listed", "stray"], [],
      [new GitBranchTip("listed", id, "2027-01-01T10:00:00+01:00")], undefined,
      [["origin/elsewhere", "a"], ["second/elsewhere", "b"], ["second/listed", "c"], ["stray", "d"]].map(([t = "", u = ""]) => new GitBranchTip(t, u.repeat(40), "2027-01-01T10:00:00+01:00")));
    const unread: GitBranches = new GitBranches("main", ["main"], ["origin"], ["origin/elsewhere"]);

    await client.switchListedBranchAsync(folder, "listed", "f1", listed, "second/listed");
    await client.switchListedBranchAsync(folder, "elsewhere", "f1", listed, "second/elsewhere");
    await client.switchListedBranchAsync(folder, "elsewhere", "f1", unread, "origin/elsewhere");
    await client.switchListedBranchAsync(folder, "stray", "f1", listed, "stray");
    await client.switchListedBranchAsync(folder, "gone", "f1", listed, "origin/gone");
    await client.switchListedBranchAsync(folder, "unlisted", "f1", null);
    await client.switchListedBranchAsync(folder, "unlisted", "f1", null, "origin/unlisted");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.switchBranch", { folder, name: "listed", basedOn: "f1", commit: id }],
      ["git.switchBranch", { folder, name: "elsewhere", basedOn: "f1", commit: "b".repeat(40), remoteBranch: "second/elsewhere" }],
      ["git.switchBranch", { folder, name: "elsewhere", basedOn: "f1", remoteBranch: "origin/elsewhere" }],
      ["git.switchBranch", { folder, name: "stray", basedOn: "f1" }],
      ["git.switchBranch", { folder, name: "gone", basedOn: "f1", remoteBranch: "origin/gone" }],
      ["git.switchBranch", { folder, name: "unlisted", basedOn: "f1" }],
      ["git.switchBranch", { folder, name: "unlisted", basedOn: "f1", remoteBranch: "origin/unlisted" }]
    ]);
  });

  it("applies, pops and drops a stash by its commit with the fingerprint each was based on", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.stashApply": null, "git.stashPop": null, "git.stashDrop": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const id: string = "0123456789abcdef0123456789abcdef01234567";

    await client.applyStashAsync(folder, id, "f1");
    await client.popStashAsync(folder, id, "f2");
    await client.dropStashAsync(folder, id, "f3");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.stashApply", { folder, id, basedOn: "f1" }],
      ["git.stashPop", { folder, id, basedOn: "f2" }],
      ["git.stashDrop", { folder, id, basedOn: "f3" }]
    ]);
  });

  it("returns the recorded commit id for both commit and amend, or null when the runtime cannot confirm it", async () => {
    const context = new FakeWindowPartContext();
    const client = new GitRuntimeClient(context);
    for (const result of ["89abcdef0123456789abcdef0123456789abcdef", null]) {
      GitFixtures.answerWith(context, { "git.commit": result, "git.amend": result });
      expect(await client.commitAsync(folder, "Fix it", "f1")).toBe(result);
      expect(await client.amendAsync(folder, "Fix it again", "f2")).toBe(result);
    }
  });

  it("sends each write with the fingerprint it was based on, and watches and unwatches the folder", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.stage": null, "git.unstage": null, "git.createBranch": null, "git.switchBranch": null, "git.commit": null, "git.push": null, "git.pull": null,
      "git.stageLines": null, "git.unstageLines": null, "git.stageChange": null, "git.unstageChange": null,
      "git.discard": null, "git.undo": null, "git.forcePush": null, "git.fetch": null,
      "git.stash": null, "git.journal": new GitJournal([], true).toJson()
    });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    const hunk: DiffHunk = new DiffHunk(1, 1, 1, 1, "", [new DiffLine(LineKind.Removed, 1, null, "a"), new DiffLine(LineKind.Added, null, 1, "b")]);

    await client.stageAsync(folder, ["a.txt"], "f1");
    await client.unstageAsync(folder, ["b.txt"], "f2");
    await client.stageAllAsync(folder, "f2");
    await client.unstageAllAsync(folder, "f2");
    await client.createBranchAsync(folder, "feature", "f3");
    await client.switchBranchAsync(folder, "main", "f4");
    await client.commitAsync(folder, "Fix it", "f5");
    await client.pushAsync(folder, "f6");
    await client.forcePushAsync(folder, "0123456789abcdef0123456789abcdef01234567", "f6", "to");
    await client.fetchAsync(folder, "f6");
    await client.fetchAsync(folder, "f6", true);
    await client.stashAsync(folder, "Lanes", false, "f6");
    await client.stashAsync(folder, null, true, "f6");
    await client.pullAsync(folder, "f7");
    await client.stageLinesAsync(folder, "a.txt", [1, 2], [hunk], "f8");
    await client.unstageLinesAsync(folder, "b.txt", [0], [], "f9");
    await client.stageChangeAsync(folder, "a.txt", new GitShownChange(new LineChange(0, 1, 2, 3, 5), "one\n", "two\n"), "f8");
    await client.unstageChangeAsync(folder, "b.txt", new GitShownChange(new LineChange(1, 4, 4, 6, 7), "", "three\n"), "f9");
    await client.discardAsync(folder, ["c.txt"], "f10");
    const journal: GitJournal = await client.journalAsync(folder);
    await client.undoAsync(folder, "7", "f11");
    await client.watchAsync(folder);
    await client.unwatchAsync(folder);

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.stage", { folder, paths: ["a.txt"], basedOn: "f1" }],
      ["git.unstage", { folder, paths: ["b.txt"], basedOn: "f2" }],
      ["git.stage", { folder, paths: [], basedOn: "f2", all: true }],
      ["git.unstage", { folder, paths: [], basedOn: "f2", all: true }],
      ["git.createBranch", { folder, name: "feature", basedOn: "f3" }],
      ["git.switchBranch", { folder, name: "main", basedOn: "f4" }],
      ["git.commit", { folder, message: "Fix it", basedOn: "f5" }],
      ["git.push", { folder, basedOn: "f6" }],
      ["git.forcePush", { folder, expected: "0123456789abcdef0123456789abcdef01234567", basedOn: "f6", destination: "to" }],
      ["git.fetch", { folder, basedOn: "f6" }],
      ["git.fetch", { folder, basedOn: "f6", allRemotes: true }],
      ["git.stash", { folder, message: "Lanes", includeUntracked: false, basedOn: "f6" }],
      ["git.stash", { folder, message: null, includeUntracked: true, basedOn: "f6" }],
      ["git.pull", { folder, basedOn: "f7" }],
      ["git.stageLines", { folder, path: "a.txt", lines: [1, 2], hunks: [hunk.toJson()], basedOn: "f8" }],
      ["git.unstageLines", { folder, path: "b.txt", lines: [0], hunks: [], basedOn: "f9" }],
      ["git.stageChange", {
        folder, path: "a.txt", originalStart: 1, originalEnd: 2, modifiedStart: 3, modifiedEnd: 5, original: "one\n", modified: "two\n", basedOn: "f8"
      }],
      ["git.unstageChange", {
        folder, path: "b.txt", originalStart: 4, originalEnd: 4, modifiedStart: 6, modifiedEnd: 7, original: "", modified: "three\n", basedOn: "f9"
      }],
      ["git.discard", { folder, paths: ["c.txt"], basedOn: "f10" }],
      ["git.journal", { folder }],
      ["git.undo", { folder, id: "7", basedOn: "f11" }],
      ["git.watch", { folder }],
      ["git.unwatch", { folder }]
    ]);
    expect(journal.checkpoints).toBe(true);
  });

  it("asks what a cherry-pick or a revert of a commit would do", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const prediction: GitPrediction = new GitPrediction(PredictionOutcome.Conflicts, ["a.txt"]);
    GitFixtures.answerWith(context, { "git.predict": prediction.toJson() });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const id: string = "0123456789abcdef0123456789abcdef01234567";

    expect(await client.predictAsync(folder, id, PredictionAction.CherryPick)).toEqual(prediction);
    await client.predictAsync(folder, id, PredictionAction.Revert);

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.predict", { folder, id, action: PredictionAction.CherryPick }],
      ["git.predict", { folder, id, action: PredictionAction.Revert }]
    ]);
  });

  it("reads a rebase's plan, checks its steps and starts it with the fingerprint it was based on", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const onto: string = "1".repeat(40);
    const id: string = "2".repeat(40);
    const plan: GitRebasePlan = new GitRebasePlan("feature", onto, onto, 0, [new GitRebaseCommit(id, "Add b", null)], [], false);
    const check: GitRebaseCheck = new GitRebaseCheck([new GitRebaseStepCheck(RebaseCheckOutcome.Clean, [])]);
    GitFixtures.answerWith(context, { "git.rebasePlan": plan.toJson(), "git.rebaseCheck": check.toJson(), "git.rebase": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const steps: RebaseStep[] = [new RebaseStep(id, RebaseAction.Pick, null)];

    expect(await client.rebasePlanAsync(folder, onto)).toEqual(plan);
    expect(await client.rebaseCheckAsync(folder, onto, steps)).toEqual(check);
    await client.rebaseAsync(folder, onto, steps, true, "f1");

    const step = { id, action: RebaseAction.Pick, message: null };
    expect(context.callsOf("requestAsync")).toEqual([
      ["git.rebasePlan", { folder, onto }],
      ["git.rebaseCheck", { folder, onto, steps: [step] }],
      ["git.rebase", { folder, onto, steps: [step], updateRefs: true, basedOn: "f1" }]
    ]);
  });

  it("reads which files still have a conflict marker line", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { "git.markerCheck": new GitMarkerCheck(["a.txt"]).toJson() });

    expect([await new GitRuntimeClient(context).markerCheckAsync(folder), context.callsOf("requestAsync")]).toEqual([
      new GitMarkerCheck(["a.txt"]), [["git.markerCheck", { folder }]]
    ]);
  });

  it("reads one side of a file's texts and saves its working-tree text with the text it read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const texts: GitFileTexts = new GitFileTexts("a.txt", "o\n", "m\n", false, false);
    GitFixtures.answerWith(context, { "git.fileTexts": texts.toJson(), "git.saveFile": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    expect(await client.fileTextsAsync(folder, "a.txt", true)).toEqual(texts);
    await client.fileTextsAsync(folder, "a.txt", true, "old.txt");
    await client.saveFileAsync(folder, "a.txt", "n\n", "m\n", "f1");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.fileTexts", { folder, path: "a.txt", staged: true }],
      ["git.fileTexts", { folder, path: "a.txt", staged: true, originalPath: "old.txt" }],
      ["git.saveFile", { folder, path: "a.txt", text: "n\n", expected: "m\n", basedOn: "f1" }]
    ]);
  });

  it("reads a conflict and sends its resolution, a continue and an abort with the fingerprint they were based on", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const conflict: GitConflict = new GitConflict("a.txt", ConflictKind.BothModified, OperationKind.Merge, "b\n", "o\n", "t\n", "m\n", "main", "feature", null, null, false, false);
    GitFixtures.answerWith(context, { "git.conflict": conflict.toJson(), "git.resolveConflict": null, "git.continueOperation": null, "git.abortOperation": null, "git.skipOperation": null });
    const client: GitRuntimeClient = new GitRuntimeClient(context);

    expect(await client.conflictAsync(folder, "a.txt")).toEqual(conflict);
    await client.resolveConflictAsync(folder, "a.txt", ConflictResolution.Text, "r\n", "f1");
    await client.resolveConflictAsync(folder, "b.txt", ConflictResolution.Delete, null, "f2");
    await client.continueOperationAsync(folder, "f3");
    await client.abortOperationAsync(folder, "f4");
    await client.skipOperationAsync(folder, "f5");

    expect(context.callsOf("requestAsync")).toEqual([
      ["git.conflict", { folder, path: "a.txt" }],
      ["git.resolveConflict", { folder, path: "a.txt", resolution: "Text", text: "r\n", basedOn: "f1" }],
      ["git.resolveConflict", { folder, path: "b.txt", resolution: "Delete", text: null, basedOn: "f2" }],
      ["git.continueOperation", { folder, basedOn: "f3" }],
      ["git.abortOperation", { folder, basedOn: "f4" }],
      ["git.skipOperation", { folder, basedOn: "f5" }]
    ]);
  });

  it("passes each changed folder to the listener until it stops listening, and logs a payload it can't read", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const changed: string[] = [];
    const stop: () => void = new GitRuntimeClient(context).onChanged(t => changed.push(t));

    context.raiseEvent("git.changed", { folder });
    context.raiseEvent("git.changed", { folder: "relative" });
    stop();
    context.raiseEvent("git.changed", { folder: "/work/other" });

    expect([changed, context.activeCallsOf("onEvent")]).toEqual([[folder], []]);
    expect(context.callsOf("log")).toEqual([
      ["The Git view ignored a change event it could not read: ProtocolFieldException: The field $.folder is invalid: expected an absolute path of at most 4096 characters."]
    ]);
  });

  it("holds the changed folders while the window is hidden and tells each once when it shows again, unless it stopped listening", () => {
    const page: PageVisibility = new PageVisibility();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const changed: string[] = [];
    const stop: () => void = new GitRuntimeClient(context).onChanged(t => changed.push(t));

    page.set(false);
    for (const name of [folder, "/work/other", folder])
      context.raiseEvent("git.changed", { folder: name });
    page.set(false);
    const hidden: readonly string[] = [...changed];
    page.set(true);
    const shown: readonly string[] = [...changed];
    page.set(true);
    page.set(false);
    context.raiseEvent("git.changed", { folder });
    stop();
    page.set(true);

    expect([hidden, shown, changed]).toEqual([[], [folder, "/work/other"], [folder, "/work/other"]]);
  });

  it("waits until the window shows, and for nothing while it does", async () => {
    const page: PageVisibility = new PageVisibility();
    const client: GitRuntimeClient = new GitRuntimeClient(new FakeWindowPartContext());
    const removed: MockInstance<typeof document.removeEventListener> = vi.spyOn(document, "removeEventListener");
    onTestFinished(() => removed.mockRestore());
    await client.shownAsync();
    page.set(false);
    let isShown: boolean = false;
    const shown: Promise<void> = client.shownAsync().then(() => {
      isShown = true;
    });
    page.set(false);
    await Promise.resolve();
    const whileHidden: readonly unknown[] = [isShown, removed.mock.calls.length];
    page.set(true);
    await shown;

    expect([whileHidden, isShown, removed.mock.calls.length]).toEqual([[false, 0], true, 1]);
  });

  it("passes each folder whose status git took too long to read to the listener until it stops listening", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const old: string[] = [];
    const stop: () => void = new GitRuntimeClient(context).onStatusStopped(t => old.push(t));

    context.raiseEvent("git.statusStopped", { folder });
    stop();

    expect([old, context.activeCallsOf("onEvent")]).toEqual([[folder], []]);
  });

  it("reads git's failure from a failed call's details, and nothing from any other error", () => {
    const failure: GitFailure = new GitFailure(FailureCode.Stale, null, "The status moved.", null);

    expect(GitRuntimeClient.failureOf(new DetailedError(failure.toJson()))).toEqual(failure);
    expect(GitRuntimeClient.failureOf(new DetailedError(undefined))).toBeNull();
    expect(GitRuntimeClient.failureOf(new DetailedError({ code: "Lost", gitCode: null, message: "x" }))).toBeNull();
    expect(GitRuntimeClient.failureOf(new Error("lost"))).toBeNull();
    expect(GitRuntimeClient.failureOf("lost")).toBeNull();
  });

  it("counts the window's failures and an answer it can't read as a request's failure, and nothing else", () => {
    const unreadable: readonly unknown[] = [() => GitStatus.fromJson("lost"), () => GitStatus.fromJson({})].map(read => {
      try {
        read();
        return null;
      }
      catch (error) {
        return error;
      }
    });

    expect([GitFixtures.lost("The runtime stopped."), ...unreadable].map(t => GitRuntimeClient.isFailure(t))).toEqual([true, true, true]);
    expect([new TypeError("Not a function."), new DetailedError(null), "lost"].map(t => GitRuntimeClient.isFailure(t))).toEqual([false, false, false]);
  });

  it("lets an error other than an unreadable answer through while reading the details", () => {
    const details: object = {
      get code(): string {
        throw new RangeError("broken double");
      }
    };

    expect(() => GitRuntimeClient.failureOf(new DetailedError(details))).toThrow(RangeError);
  });

  it("lets an error other than an unreadable payload through a change event", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new GitRuntimeClient(context).onChanged(() => undefined);
    const payload: JsonValue = {
      get folder(): string {
        throw new RangeError("broken double");
      }
    };

    expect(() => context.raiseEvent("git.changed", payload)).toThrow(RangeError);
    expect(context.callsOf("log")).toEqual([]);
  });
});
