/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type EffectRef, effect, type EnvironmentProviders, Injector, type Provider, type Signal, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { CommandRun, NotificationAction, NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { UnansweredCallException } from "@noldova/desktop.protocol/testing";
import { NotificationHandle, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import type { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import {
  type ConflictKind, DiffFile, DiffHunk, DiffLine, FileChange, type FailureCode, FileState, GitBranches, GitBranchTip, type GitBranchTrack, type GitCode, GitCommandLog, GitCommitSignature, GitCommitSigning, GitDiff, GitFailure, GitHooks, type GitOperation, GitPrediction,
  GitPushDestination, type GitRemote, GitRepositoryScan, GitSeenRepository, GitStatus, LineCounts, LineKind, PredictionOutcome, ScanEnd, SignatureState, SigningFormat, StatusEntry, type StatusUpstream
} from "@noldova/git.protocol";
import { onTestFinished } from "vitest";

import { GitFolder } from "../../src/app/services/git-folder.ts";
import { GitPendingSwitch } from "../../src/app/services/git-pending-switch.ts";
import { GitRecentRepositories } from "../../src/app/services/git-recent-repositories.ts";

export class FailedRequest extends WindowException {
  public override readonly name: string = "FailedRequest";
  public readonly details: JsonValue;

  public constructor(message: string, details: JsonValue = null) {
    super(message);
    this.details = details;
  }
}

export class FixtureLine {
  public readonly kind: LineKind;
  public readonly text: string;

  public constructor(kind: LineKind, text: string) {
    this.kind = kind;
    this.text = text;
  }
}

export interface IFixtureStatusOptions {
  readonly branch?: string | null;
  readonly head?: string | null;
  readonly operation?: GitOperation | null;
  readonly remote?: GitRemote | null;
  readonly truncated?: boolean;
  readonly fingerprint?: string;
  readonly uncheckedLfsFiles?: number;
  readonly fetchedAt?: string | null;
  readonly repository?: string | null;
}

export class GitFixtures {
  public static readonly folder: string = "/work/project";
  public static readonly watching: Readonly<Record<string, JsonValue>> = {
    "git.watch": null, "git.unwatch": null, "git.predict": new GitPrediction(PredictionOutcome.Unavailable, []).toJson(), "git.commandLog": new GitCommandLog([]).toJson(),
    "git.commitSignature": new GitCommitSignature("0".repeat(40), SignatureState.None, null, null).toJson(),
    "git.commitSigning": new GitCommitSigning(false, SigningFormat.OpenPgp).toJson(),
    "git.pullHooks": new GitHooks([]).toJson(),
    "git.pushDestination": new GitPushDestination("to").toJson(),
    "git.scanRepositories": new GitRepositoryScan(ScanEnd.Repository, []).toJson()
  };

  public static entry(path: string, index: FileState, worktree: FileState, counts: LineCounts | null = new LineCounts(2, 1),
    conflict: ConflictKind | null = null): StatusEntry {
    return new StatusEntry(path, undefined, null, undefined, Object.isNull(conflict) ? index : FileState.Unmodified, Object.isNull(conflict) ? worktree : FileState.Unmodified, conflict,
      null, Object.isNull(conflict) && index !== FileState.Unmodified && index !== FileState.Untracked ? counts : null,
      Object.isNull(conflict) && worktree !== FileState.Unmodified ? counts : null);
  }

  public static status(entries: readonly StatusEntry[] = [], upstream: StatusUpstream | null = null, options: IFixtureStatusOptions = {}): GitStatus {
    return new GitStatus(Object.isUndefined(options.branch) ? "main" : options.branch,
      Object.isUndefined(options.head) ? "0123456789abcdef0123456789abcdef01234567" : options.head, upstream, entries,
      options.truncated ?? false, options.fingerprint ?? "f1", options.operation ?? null, options.remote ?? null,
      options.uncheckedLfsFiles ?? 0, options.fetchedAt ?? null, false, undefined, options.repository ?? null);
  }

  // The repository, branch and commit an action carries when it was asked for on `status()`.
  public static seen(): JsonValue {
    return GitSeenRepository.of(GitFixtures.status()).toJson();
  }

  public static remoteIdOf(index: number): string {
    return index.toString(16).padStart(40, "0");
  }

  public static branches(current: string | null, branches: readonly string[], remoteBranches: readonly string[] = [], tracks: readonly GitBranchTrack[] = []): GitBranches {
    return new GitBranches(current, branches, remoteBranches.map(t => t.slice(0, t.indexOf("/"))).filter((t, i, all) => all.indexOf(t) === i), remoteBranches, tracks, [], undefined,
      remoteBranches.map((t, index) => new GitBranchTip(t, GitFixtures.remoteIdOf(index), "2026-11-23T10:00:00+01:00")));
  }

  public static diff(path: string, ...lines: readonly FixtureLine[]): GitDiff {
    return GitFixtures.diffUnder(path, "", ...lines);
  }

  public static diffUnder(path: string, header: string, ...lines: readonly FixtureLine[]): GitDiff {
    const hunk: DiffHunk = new DiffHunk(1, 1, 1, 2, header, lines.map(({ kind, text }) =>
      new DiffLine(kind, kind === LineKind.Context || kind === LineKind.Removed ? 1 : null, kind === LineKind.Context || kind === LineKind.Added ? 1 : null, text)));
    return new GitDiff([new DiffFile(path, undefined, path, undefined, FileChange.Modified, null, null, false, null, [hunk], false)], 0, 0, false);
  }

  public static failure(code: FailureCode, gitCode: GitCode | null = null, message: string = "Git refused.", gitVersion: string | null = null, commandId: string | null = null): FailedRequest {
    const failure: GitFailure = new GitFailure(code, gitCode, message, gitVersion, undefined, commandId);
    return new FailedRequest(failure.message, failure.toJson());
  }

  public static lost(message: string): FailedRequest {
    return new FailedRequest(message);
  }

  // The warning Git posts for an action that went through, or ran nothing, with something to look at.
  public static warnedNotice(action: string, message: string): NotificationPost {
    return new NotificationPost(QualifiedName.parse("git.actionWarning"), null, action, message, NotificationSeverity.Warning, null, [], null);
  }

  // What a failure with something more to show offers: the command log at the failed command.
  public static showDetails(commandId: string, folder: string = GitFixtures.folder): NotificationAction {
    return new NotificationAction("Show details", new CommandRun(QualifiedName.parse("git.openCommandLog"), { folder, commandId }));
  }

  // The error notification Git posts for an action it refused or that failed, with what the person may do next.
  public static failedNotice(action: string, message: string, actions: readonly NotificationAction[] = []): NotificationPost {
    return new NotificationPost(QualifiedName.parse("git.actionFailed"), null, action, message, NotificationSeverity.Error, null, actions, null);
  }

  public static setUp(context: FakeWindowPartContext, providers: readonly (Provider | EnvironmentProviders)[] = [], inFront?: Signal<boolean>): WritableSignal<string | null> {
    const folder: WritableSignal<string | null> = signal(GitFixtures.folder);
    const unregister: () => void = Object.isUndefined(inFront) ? GitFolder.provide(context, folder) : GitFolder.provide(context, folder, inFront);
    TestBed.configureTestingModule({
      providers: [{ provide: WindowPartTokens.context, useValue: context }, { provide: WindowPartTokens.activeDocument, useValue: signal(true) },
        { provide: WindowPartTokens.shown, useValue: signal(true) }, ...providers]
    });
    GitFixtures.answerOpenDocuments(context);
    context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    onTestFinished(unregister);
    onTestFinished(() => GitPendingSwitch.target.set(null));
    onTestFinished(() => localStorage.removeItem("git.commitDrafts"));
    const opened: readonly string[] = GitRecentRepositories.opened();
    onTestFinished(() => GitRecentRepositories.forget(new Set(GitRecentRepositories.opened().filter(t => !opened.includes(t)))));
    return folder;
  }

  public static answerOpenDocuments(context: FakeWindowPartContext): void {
    context.allow("registerCloseCheck");
    context.answer("documentGroupOf", () => signal(null));
    context.answer("listOpenDocumentsAsync", async name => [...new Set(context.callsOf("openDocument").filter(t => t[0] === name).map(t => t[1]))]
      .filter(t => Object.isString(t)));
  }

  public static answerWith(context: FakeWindowPartContext, answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>): void {
    context.answer("requestAsync", async method => GitFixtures.answerFor(answers, method));
  }

  public static answerFor(answers: Readonly<Record<string, JsonValue | Error | ((params: unknown) => JsonValue | Error)>>, method: string, params: unknown = null): JsonValue {
    const found: JsonValue | Error | ((params: unknown) => JsonValue | Error) | undefined = answers[method];
    if (Object.isUndefined(found))
      throw new UnansweredCallException(`requestAsync ${method}`);
    const answer: JsonValue | Error = Object.isFunction(found) ? found(params) : found;
    if (answer instanceof Error)
      throw answer;
    return answer;
  }

  public static untilAsync(done: () => boolean): Promise<void> {
    const injector: Injector = TestBed.inject(Injector);
    return new Promise(resolve => {
      const watch: EffectRef = effect(() => {
        if (!done())
          return;
        watch.destroy();
        resolve();
      }, { injector });
    });
  }

  // Resolves once `count` notifications have been posted, answering each as setUp does.
  public static noticedAsync(context: FakeWindowPartContext, count: number): Promise<void> {
    return new Promise(resolve => {
      if (context.callsOf("postNotificationAsync").length >= count)
        resolve();
      context.answer("postNotificationAsync", async () => {
        if (context.callsOf("postNotificationAsync").length >= count)
          resolve();
        return await Promise.resolve(new NotificationHandle("n1", () => undefined));
      });
    });
  }

  public static loggedAsync(context: FakeWindowPartContext, count: number): Promise<void> {
    return new Promise(resolve => context.answer("log", () => {
      if (context.callsOf("log").length === count)
        resolve();
    }));
  }
}
