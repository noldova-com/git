/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, DestroyRef, effect, ErrorHandler, inject, Injectable, InjectionToken, signal, type Signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { CommandRun, NotificationAction, QualifiedName } from "@noldova/desktop.protocol";
import { type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";
import {
  type ConflictResolution, type DiffHunk, DiffScope, DiffScopeKind, FailureCode, FileState, type GitBranches, GitCode, type GitCommitMessage,
  type GitCommitSigning, type GitConflict, type GitDiff, type GitFailure, type GitHooks, type GitJournal, type GitJournalEntry, type GitMarkerCheck, type GitOperation, type GitRemote, type GitShownFile, GitStageProgress,
  type GitStatus, OperationKind, type RebaseStep, type StatusEntry, UndoMode
} from "@noldova/git.protocol";
import { DialogService } from "@noldova/ui.components.angular";

import { GitForcePushDialogComponent } from "../components/git-force-push-dialog/git-force-push-dialog.component.ts";
import { GitDiscardOutcome } from "../enums/git-discard-outcome.ts";
import { GitFileGroupKind } from "../enums/git-file-group-kind.ts";
import { GitFileLayout } from "../enums/git-file-layout.ts";
import { GitViewPhase } from "../enums/git-view-phase.ts";
import { StatusMissingException } from "../exceptions/status-missing.exception.ts";
import { GitFileGroup } from "../models/git-file-group.ts";
import { GitForcePushOffer } from "../models/git-force-push-offer.ts";
import { GitMissingContent } from "../models/git-missing-content.ts";
import { GitRunningUndo } from "../models/git-running-undo.ts";
import type { GitShownChange } from "../models/git-shown-change.ts";
import { GitStatusCounts } from "../models/git-status-counts.ts";
import { GitStatusMoves } from "../models/git-status-moves.ts";
import { GitWriteTarget } from "../models/git-write-target.ts";
import { Resources } from "../../resources.ts";
import { GitActionNotices } from "./git-action-notices.ts";
import { GitCommitDrafts } from "./git-commit-drafts.ts";
import { GitCommitPrefixes } from "./git-commit-prefixes.ts";
import { GitFolder } from "./git-folder.ts";
import { GitFolderWatch } from "./git-folder-watch.ts";
import { GitNewBranch } from "./git-new-branch.ts";
import { GitPendingSwitch } from "./git-pending-switch.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";
import { GitShownFailure } from "./git-shown-failure.ts";
import { GitSigningRead } from "../models/git-signing-read.ts";

// The read whose status a counted read is for: the folder, and the read's number, which a later read moves on.
interface ICountWanted {
  readonly folder: string;
  readonly read: number;
}

@Injectable()
export class GitViewStateService {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly watch: GitFolderWatch = new GitFolderWatch(this.client);
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly notices: GitActionNotices = new GitActionNotices(this.context, Resources.gitModule);
  private readonly diffs: Map<string, Promise<GitDiff>> = new Map();
  // Whether a refresh goes on to read the line counts; a view that shows none, such as a diff document's, provides false.
  public static readonly countsLines: InjectionToken<boolean> = new InjectionToken<boolean>("GitViewStateService.countsLines");
  private readonly countsLines: boolean = inject(GitViewStateService.countsLines, { optional: true }) ?? true;
  private reads: number = 0;
  // The read whose status the view shows, or the folder opened or the stage or unstage that moved its rows since: an earlier read's answer is older.
  private shownRead: number = 0;
  // The newest status read started and its promise: a write whose own read gives way to it stays busy until it answers.
  private newestRead: number = 0;
  private newestReading: Promise<void> = Promise.resolve();
  private isCounting: boolean = false;
  private counting: Promise<void> = Promise.resolve();
  // While a stage or unstage shows its moved rows, a change git's own write makes reads nothing: the refresh after the write shows it.
  private isMoving: boolean = false;
  private readonly writing: WritableSignal<string | null> = signal(null);
  private countWanted: ICountWanted | null = null;
  private opened: number = 0;
  private branchLoads: number = 0;
  private prefilled: string = "";
  // The commit Amend was turned on for, and a number each turn of it on or off moves on, so a message read for an earlier turn fills nothing.
  private amendedHead: string | null = null;
  private amendments: number = 0;
  private signingReads: number = 0;
  private readonly signing: WritableSignal<GitSigningRead | null> = signal<GitSigningRead | null>(null);

  public readonly folder: Signal<string | null> = GitFolder.folder;
  public readonly folderFailure: Signal<string | null> = GitFolder.failure;
  public readonly phase: WritableSignal<GitViewPhase> = signal(GitViewPhase.NoFolder);
  public readonly status: WritableSignal<GitStatus | null> = signal(null);
  // The status whose line counts were read for it, not carried over from one before it.
  private readonly counted: WritableSignal<GitStatus | null> = signal(null);
  // Whether the counts shown are those of the status shown. A write that rests on what they say, as one that takes only files whose lines didn't change, needs that.
  public readonly isCounted: Signal<boolean> = computed(() => !Object.isNull(this.status()) && this.counted() === this.status());
  public readonly branches: WritableSignal<GitBranches | null> = signal(null);
  public readonly pullHooks: WritableSignal<readonly string[] | null> = signal(null);
  public readonly failure: WritableSignal<GitShownFailure | null> = signal(null);
  public readonly watchFailure: WritableSignal<GitShownFailure | null> = signal(null);
  // Whether git took too long to read the status since the shown one, which may be old by now.
  public readonly isStatusOld: WritableSignal<boolean> = signal(false);
  public readonly readFolder: WritableSignal<string> = signal("");
  public readonly readFailure: WritableSignal<GitShownFailure | null> = signal(null);
  public readonly gitVersion: WritableSignal<string | null> = signal(null);
  public readonly busy: WritableSignal<boolean> = signal(false);
  // The action the running write was started by, named when the person tries another while it runs.
  private running: string = "";
  // The folder whose status shows, which falls behind the shown folder until the view has opened that one.
  private statusFolder: string | null = null;
  public readonly discarded: WritableSignal<GitJournalEntry | null> = signal(null);
  public readonly undoing: WritableSignal<GitRunningUndo | null> = signal(null);
  // The running stage's progress, once it has run long enough to show it.
  public readonly staging: WritableSignal<GitStageProgress | null> = signal(null);
  // True once the person cancelled the running stage, which stops before git's next batch.
  public readonly stageStopping: WritableSignal<boolean> = signal(false);
  public readonly recentActions: WritableSignal<readonly GitJournalEntry[]> = signal([]);
  public readonly fileLayout: WritableSignal<GitFileLayout> = signal(GitFileLayout.Tree);
  // The groups the person folded, kept while the view is open, so a group that empties and comes back stays folded.
  private readonly folded: WritableSignal<ReadonlySet<GitFileGroupKind>> = signal<ReadonlySet<GitFileGroupKind>>(new Set<GitFileGroupKind>());
  public readonly foldedGroups: Signal<ReadonlySet<GitFileGroupKind>> = this.folded.asReadonly();
  public readonly message: WritableSignal<string> = signal("");
  public readonly amending: WritableSignal<boolean> = signal(false);
  public readonly groups: Signal<readonly GitFileGroup[]> = computed(() => GitFileGroup.groupsOf(this.status()?.entries ?? []));
  public readonly conflicts: Signal<number> = computed(() => this.countOf(GitFileGroupKind.Conflicts));
  public readonly staged: Signal<number> = computed(() => this.countOf(GitFileGroupKind.Staged));
  public readonly commitSigning: Signal<GitCommitSigning | null> = computed(() => {
    const read = this.signing();
    return !Object.isNull(read) && read.folder === this.folder() ? read.signing : null;
  });
  public readonly prefix: Signal<string | null> = computed(() => {
    const folder: string | null = this.folder();
    const branch: string | null = this.status()?.branch ?? null;
    return Object.isNull(folder) || Object.isNull(branch) ? null : GitCommitPrefixes.prefixFor(folder, branch);
  });
  // The repository the running write began in, while the view shows another one.
  public readonly writesElsewhere: Signal<string | null> = computed(() => this.writing() === this.folder() ? null : this.writing());
  public readonly canWrite: Signal<boolean> = computed(() => !this.busy() && !Object.isNull(this.status()));
  public readonly canPull: Signal<boolean> = computed(() => {
    const status: GitStatus | null = this.status();
    return this.canWrite() && !Object.isNull(status) && !Object.isNull(status.branch) && !Object.isNull(status.upstream) && !status.upstream.gone;
  });
  public readonly canPush: Signal<boolean> = computed(() => {
    const status: GitStatus | null = this.status();
    return this.canWrite() && !Object.isNull(status) && !Object.isNull(status.branch) && (Object.isNull(status.upstream) || status.upstream.ahead > 0);
  });
  public readonly canStash: Signal<boolean> = computed(() => {
    const status: GitStatus | null = this.status();
    return this.canWrite() && !Object.isNull(status) && status.entries.length > 0;
  });
  public readonly canStageAll: Signal<boolean> = computed(() => this.canWrite() && this.countOf(GitFileGroupKind.Changes) > 0);
  public readonly canAmend: Signal<boolean> = computed(() => {
    const status: GitStatus | null = this.status();
    return !Object.isNull(status) && !Object.isNull(status.head) && Object.isNull(status.operation)
      && !(!Object.isNull(status.upstream) && !status.upstream.gone && status.upstream.ahead === 0);
  });
  public readonly commitMessage: Signal<string> = computed(() => {
    const typed: string = this.message().trim();
    return typed.length > 0 ? typed : this.status()?.operation?.message ?? "";
  });
  public readonly canCommit: Signal<boolean> = computed(() => {
    const status: GitStatus | null = this.status();
    return this.canWrite() && !Object.isNull(status) && this.conflicts() === 0 && this.commitMessage().length > 0
      && (this.amending() ? this.canAmend() : this.staged() > 0 || status.operation?.commitsUnchanged === true);
  });
  // The operation in progress when it is out of conflict with nothing staged, so git makes no commit of it: a rebase goes on, any other is skipped or aborted.
  // Null while the status is cut short, since a staged or conflicted path can be among those it leaves out.
  public readonly emptied: Signal<GitOperation | null> = computed(() => {
    const status: GitStatus | null = this.status();
    return Object.isNull(status) || status.truncated || this.conflicts() > 0 || this.staged() > 0 || status.operation?.commitsUnchanged === true ? null : status.operation;
  });
  // True while only a skip or an abort ends the operation, since git neither commits nor continues it.
  public readonly skipsOnly: Signal<boolean> = computed(() => {
    const emptied: GitOperation | null = this.emptied();
    return !Object.isNull(emptied) && emptied.kind !== OperationKind.Rebase;
  });

  public constructor() {
    const destroyed: DestroyRef = inject(DestroyRef);
    effect(onCleanup => {
      const folder: string | null = this.folder();
      this.folderFailure();
      GitFolder.isLooking();
      untracked(() => void this.openAsync(folder));
      if (!Object.isNull(folder))
        onCleanup(() => void this.unwatchAsync(folder));
    });
    effect(() => {
      const prefix: string = this.prefix() ?? "";
      untracked(() => {
        if (!this.amending() && this.isUntouched())
          this.fillMessage(prefix);
      });
    });
    destroyed.onDestroy(this.client.onChanged(t => {
      if (t === this.folder() && !this.isMoving)
        void this.refreshAsync();
    }));
    destroyed.onDestroy(this.client.onStatusStopped(t => {
      if (t === this.folder() && this.phase() === GitViewPhase.Ready)
        this.isStatusOld.set(true);
    }));
    // Line counts still to be read, as while the window is hidden, are for no view then.
    destroyed.onDestroy(() => this.reads++);
    const focused = (): void => void (this.phase() === GitViewPhase.NotRepository ? this.followAgainAsync() : this.loadSigningAsync());
    window.addEventListener("focus", focused);
    destroyed.onDestroy(() => window.removeEventListener("focus", focused));
  }

  public static messageOf(error: unknown): string {
    return GitShownFailure.messageOf(error);
  }

  // The repository shown and its status, which an action takes as the person asks for it; null until the shown repository's own status is read.
  public target(): GitWriteTarget | null {
    const folder: string | null = this.folder();
    return folder === this.statusFolder ? GitWriteTarget.of(folder, this.status()) : null;
  }

  // Whether the view shows another repository than the one the action was asked for in, which a warning then says.
  public async hasLeftAsync(folder: string, action: string): Promise<boolean> {
    if (this.folder() === folder)
      return false;
    await this.notices.warnAsync(this.titleOf(action, folder), Resources.formatAskLeft(folder));
    return true;
  }

  // What a write in the repository is based on: the status shown, or, while the view shows another repository, one read for the write alone. Null without
  // either; a read that fails is said, titled by the action and its repository, also once the view has come back to that one.
  public async targetInAsync(folder: string, action: string): Promise<GitWriteTarget | null> {
    if (this.folder() === folder)
      return this.target();
    try {
      return new GitWriteTarget(folder, await this.client.statusAsync(folder));
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      const failed: GitShownFailure = GitShownFailure.of(error, folder);
      await this.notices.failAsync(Resources.formatRepositoryAction(action, folder), failed.message, failed.actions);
      return null;
    }
  }

  // Says why the action failed in the repository, which its title names, once the view shows another one and nothing shown says it.
  public async failElsewhereAsync(folder: string, action: string, failed: GitShownFailure): Promise<void> {
    if (this.folder() !== folder)
      await this.notices.failAsync(this.titleOf(action, folder), failed.message, failed.actions);
  }

  // Says that nothing was discarded, since the path can be shown for more than one file.
  public async sayInexactAsync(path: string): Promise<void> {
    await this.notices.warnAsync(Resources.discardLabel, Resources.formatDiscardInexact(path));
  }

  // Says, titled by the action the person tried, that it waits for the write already running, naming that write.
  public async sayRunningAsync(action: string): Promise<void> {
    await this.notices.warnAsync(action, Resources.formatWriteRunning(this.titleOf(this.running, this.writing())));
  }

  public refreshAsync(): Promise<void> {
    const read: number = ++this.reads;
    const reading: Promise<void> = this.readStatusAsync(read);
    this.newestRead = read;
    this.newestReading = reading;
    return reading;
  }

  // Waits for the counts of the status shown, and says, titled by the action, that nothing was written when they can't be had. Once the view shows another
  // repository, what asks next says so.
  public async isRecountedAsync(folder: string, action: string): Promise<boolean> {
    let reading: Promise<void>;
    do {
      reading = this.newestReading;
      await reading;
      await this.counting;
    }
    while (reading !== this.newestReading);
    if (this.isCounted() || this.folder() !== folder)
      return true;
    await this.notices.warnAsync(this.titleOf(action, folder), Resources.recountFailedMessage);
    return false;
  }

  public async loadBranchesAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder))
      return;
    const opened: number = this.opened;
    const load: number = ++this.branchLoads;
    const isCurrent = (): boolean => opened === this.opened && load === this.branchLoads;
    try {
      const branches: GitBranches = await this.client.branchesAsync(folder);
      if (isCurrent())
        this.branches.set(branches);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      if (isCurrent())
        this.failure.set(GitShownFailure.of(error, folder));
    }
  }

  public async loadSigningAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder))
      return;
    const read: number = ++this.signingReads;
    try {
      const signing: GitCommitSigning = await this.client.commitSigningAsync(folder);
      if (read === this.signingReads)
        this.signing.set(new GitSigningRead(folder, signing));
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      this.context.log(Resources.formatSigningFailed(GitViewStateService.messageOf(error)));
    }
  }

  public async loadPullHooksAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder) || !Object.isNull(this.pullHooks()))
      return;
    const opened: number = this.opened;
    try {
      const hooks: GitHooks = await this.client.pullHooksAsync(folder);
      if (opened === this.opened)
        this.pullHooks.set(hooks.hooks);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      if (opened === this.opened)
        this.context.log(Resources.formatPullHooksFailed(GitViewStateService.messageOf(error)));
    }
  }

  // The path a staged rename moved the file from, or null for any other change and for a path that isn't UTF-8, which its text doesn't name.
  public static originalPathOf(status: GitStatus | null, path: string): string | null {
    return status?.entries.find(t => t.path === path && t.index === FileState.Renamed && Object.isUndefined(t.originalPathBytes))?.originalPath ?? null;
  }

  // Reads the one file's diff on this side, once for each status: a large status's whole diff would read every changed file to show one.
  public diffAsync(scope: DiffScopeKind, path: string): Promise<GitDiff> {
    const folder: string | null = this.folder();
    const status: GitStatus | null = this.status();
    if (Object.isNull(folder) || Object.isNull(status))
      return Promise.reject(new StatusMissingException());
    const key: string = Resources.formatDiffKey(status.fingerprint, scope, path);
    const known: Promise<GitDiff> | undefined = this.diffs.get(key);
    if (!Object.isUndefined(known))
      return known;
    const originalPath: string | null = scope === DiffScopeKind.Staged ? GitViewStateService.originalPathOf(status, path) : null;
    const diff: Promise<GitDiff> = this.client.diffAsync(folder, new DiffScope(scope), path, originalPath);
    this.diffs.set(key, diff);
    void diff.catch(() => this.diffs.delete(key));
    return diff;
  }

  // The file's diff on this side as git.loadDiff takes it, or null without a folder.
  public missingContentOf(scope: DiffScopeKind, path: string): GitMissingContent | null {
    const folder: string | null = this.folder();
    const originalPath: string | null = scope === DiffScopeKind.Staged ? GitViewStateService.originalPathOf(this.status(), path) : null;
    return Object.isNull(folder) ? null : new GitMissingContent(folder, new DiffScope(scope), path, originalPath);
  }

  public conflictAsync(path: string, target: GitWriteTarget | null): Promise<GitConflict> {
    return Object.isNull(target) ? Promise.reject(new StatusMissingException()) : this.client.conflictAsync(target.folder, path);
  }

  public markerCheckAsync(): Promise<GitMarkerCheck> {
    const folder: string | null = this.folder();
    return Object.isNull(folder) ? Promise.reject(new StatusMissingException()) : this.client.markerCheckAsync(folder);
  }

  // Based on the target the shown conflict was read under, so a file that changed since is refused as Stale, not written over.
  public resolveConflictAsync(path: string, resolution: ConflictResolution, text: string | null, target: GitWriteTarget | null): Promise<boolean> {
    return this.writeAsync(Resources.resolveConflictTitle, (folder, basedOn) => this.client.resolveConflictAsync(folder, path, resolution, text, basedOn), null, undefined, target);
  }

  public continueOperationAsync(): Promise<boolean> {
    return this.writeAsync(Resources.continueOperationTitle, (folder, basedOn) => this.client.continueOperationAsync(folder, basedOn));
  }

  public abortOperationAsync(): Promise<boolean> {
    return this.writeAsync(Resources.abortOperationTitle, (folder, basedOn) => this.client.abortOperationAsync(folder, basedOn));
  }

  public skipOperationAsync(): Promise<boolean> {
    return this.writeAsync(Resources.skipOperationTitle, (folder, basedOn) => this.client.skipOperationAsync(folder, basedOn));
  }

  public stageAsync(paths: readonly string[], pathBytes: readonly string[] | null = null): Promise<boolean> {
    return this.moveAsync(Resources.stageLabel, t => GitStatusMoves.staged(t, paths, pathBytes),
      (folder, basedOn) => this.showingStageAsync(progress => this.client.stageAsync(folder, paths, basedOn, progress, pathBytes)), Resources.stageMovedMessage);
  }

  public unstageAsync(paths: readonly string[], pathBytes: readonly string[] | null = null): Promise<boolean> {
    return this.moveAsync(Resources.unstageLabel, t => GitStatusMoves.unstaged(t, paths, pathBytes),
      (folder, basedOn) => this.client.unstageAsync(folder, paths, basedOn, pathBytes), Resources.unstageMovedMessage);
  }

  // Stages or unstages the one file a diff showed, in the repository the diff was read in, only while the file still is as it was shown.
  public async moveFileAsync(path: string, staged: boolean, shown: GitShownFile, repository: string | null, target: GitWriteTarget): Promise<boolean> {
    const entries: readonly StatusEntry[] = target.status.entries.filter(t => t.path === path);
    if (entries.length > 0 && entries.every(t => !Object.isUndefined(t.pathBytes))) {
      await this.notices.warnAsync(staged ? Resources.unstageLabel : Resources.stageLabel, Resources.formatMoveInexact(path, staged));
      return false;
    }
    const paths: readonly string[] = [path];
    const bytes: readonly string[] = [""];
    return await (staged
      ? this.moveAsync(Resources.unstageLabel, t => GitStatusMoves.unstaged(t, paths, bytes),
        (folder, basedOn) => this.client.unstageAsync(folder, paths, basedOn, bytes, repository, shown), null, target)
      : this.moveAsync(Resources.stageLabel, t => GitStatusMoves.staged(t, paths, bytes),
        (folder, basedOn) => this.showingStageAsync(progress => this.client.stageAsync(folder, paths, basedOn, progress, bytes, repository, shown)), null, target));
  }

  public setGroupOpen(kind: GitFileGroupKind, isOpen: boolean): void {
    const folded: Set<GitFileGroupKind> = new Set<GitFileGroupKind>(this.folded());
    if (isOpen)
      folded.delete(kind);
    else
      folded.add(kind);
    this.folded.set(folded);
  }

  // Discards the paths in the target, the one a dialog counted from, or else the repository shown.
  public discardAsync(paths: readonly string[], target: GitWriteTarget | null = this.target()): Promise<GitDiscardOutcome> {
    return this.discardWithAsync(target, (folder, basedOn) => this.client.discardAsync(folder, paths, basedOn));
  }

  // Discards every change of the working folder, also those a long list doesn't show, as the runtime reads them from the target's status.
  public discardAllAsync(target: GitWriteTarget | null = this.target()): Promise<GitDiscardOutcome> {
    return this.discardWithAsync(target, (folder, basedOn) => this.client.discardAllAsync(folder, basedOn));
  }

  // Offers to undo the discard's own entry, as the runtime answers it, only while the view still shows the repository it ran in.
  // A discard whose status the repository moved past is refused as Stale, and answers Moved with no notification once the view has read the status again;
  // when the view shows another repository by then, a notification says so instead.
  private async discardWithAsync(target: GitWriteTarget | null, discard: (folder: string, basedOn: string) => Promise<GitJournalEntry | null>): Promise<GitDiscardOutcome> {
    const opened: number = this.opened;
    let isMoved: boolean = false;
    const isWritten: boolean = await this.writeAsync(Resources.discardLabel, async (folder, basedOn) => {
      try {
        const entry: GitJournalEntry | null = await discard(folder, basedOn);
        if (opened === this.opened)
          this.discarded.set(entry?.undo === UndoMode.Checkpoint ? entry : null);
      } catch (error) {
        isMoved = GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale && folder === this.folder();
        throw error;
      }
    }, null, undefined, target);
    return isWritten ? GitDiscardOutcome.Discarded : isMoved ? GitDiscardOutcome.Moved : GitDiscardOutcome.NotDiscarded;
  }

  public undoDiscardAsync(): Promise<boolean> {
    const entry: GitJournalEntry | null = this.discarded();
    return Object.isNull(entry) ? Promise.resolve(false) : this.undoEntryAsync(entry);
  }

  public undoEntryAsync(entry: GitJournalEntry): Promise<boolean> {
    return this.writeAsync(Resources.undoLabel, async (folder, basedOn) => {
      const progress: string = crypto.randomUUID();
      this.undoing.set(new GitRunningUndo(progress, false));
      const stop: () => void = this.client.onUndoProgress(t => {
        if (t.progress === progress)
          this.undoing.set(new GitRunningUndo(progress, true));
      });
      try {
        await this.client.undoAsync(folder, entry.id, basedOn, progress);
      }
      finally {
        stop();
        this.undoing.set(null);
      }
    }, true);
  }

  // Runs a stage with a progress id, and shows its latest progress once it has run for a while, until it ends.
  private async showingStageAsync(stage: (progress: string) => Promise<void>): Promise<void> {
    const progress: string = crypto.randomUUID();
    let latest: GitStageProgress = new GitStageProgress(progress, 0, 0);
    let isShown: boolean = false;
    const stop: () => void = this.client.onStageProgress(t => {
      if (t.progress !== progress)
        return;
      latest = t;
      if (isShown)
        this.staging.set(t);
    });
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      isShown = true;
      this.staging.set(latest);
    }, Resources.stageProgressDelayMilliseconds);
    try {
      await stage(progress);
    }
    finally {
      clearTimeout(timer);
      stop();
      this.staging.set(null);
      this.stageStopping.set(false);
    }
  }

  // Asks the running stage to stop before its next batch: what git has staged stays, and the list shows it once the stage ends.
  public cancelStage(): void {
    const staging: GitStageProgress | null = this.staging();
    if (Object.isNull(staging) || this.stageStopping())
      return;
    this.stageStopping.set(true);
    this.client.cancelStageAsync(staging.progress).catch((error: unknown) => {
      this.stageStopping.set(false);
      this.context.log(Resources.formatStageCancelFailed(GitViewStateService.messageOf(error)));
    });
  }

  // Stops the running undo while it still waits or checks; once it writes, the runtime ignores a cancel, so Cancel is off then.
  public cancelUndo(): void {
    const undoing: GitRunningUndo | null = this.undoing();
    if (Object.isNull(undoing) || undoing.isWriting)
      return;
    this.client.cancelUndoAsync(undoing.progress).catch((error: unknown) => this.context.log(Resources.formatUndoCancelFailed(GitViewStateService.messageOf(error))));
  }

  public async readRecentActionsAsync(): Promise<void> {
    const folder: string | null = this.folder();
    const journal: GitJournal | null = Object.isNull(folder) ? null : await this.readJournalAsync(folder);
    if (!Object.isNull(journal) && folder === this.folder())
      this.recentActions.set([...journal.entries].reverse());
  }

  public async canUndoDiscardAsync(): Promise<boolean> {
    const folder: string | null = this.folder();
    return !Object.isNull(folder) && (await this.readJournalAsync(folder))?.checkpoints === true;
  }

  public stageLinesAsync(path: string, lines: readonly number[], hunks: readonly DiffHunk[], staged: boolean): Promise<boolean> {
    return this.writeAsync(staged ? Resources.unstageLabel : Resources.stageLabel,
      (folder, basedOn) => staged
        ? this.client.unstageLinesAsync(folder, path, lines, hunks, basedOn) : this.client.stageLinesAsync(folder, path, lines, hunks, basedOn),
      true);
  }

  public stageChangeAsync(path: string, change: GitShownChange, staged: boolean, repository: string | null, target: GitWriteTarget): Promise<boolean> {
    return this.writeAsync(staged ? Resources.unstageLabel : Resources.stageLabel,
      (folder, basedOn) => staged
        ? this.client.unstageChangeAsync(folder, path, change, basedOn, repository) : this.client.stageChangeAsync(folder, path, change, basedOn, repository),
      true, undefined, target);
  }

  public async switchBranchAsync(name: string, remoteBranch: string | null = null): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder))
      return;
    const listed: GitBranches | null = this.branches();
    await GitPendingSwitch.runAsync(folder, name, async () => {
      await this.writeAsync(Resources.switchBranchTitle, (at, basedOn) => this.client.switchListedBranchAsync(at, name, basedOn, listed, remoteBranch));
    });
  }

  public createBranchAsync(name: string): Promise<boolean> {
    return this.writeAsync(Resources.createBranchTitle, (folder, basedOn) => this.client.createBranchAsync(folder, name, basedOn));
  }

  // A push refused as behind offers Force push, a lease on the upstream's commit the status read, when the status shows the upstream
  // ahead with that commit, and Fetch otherwise, as the notification's action.
  // The notification names the repository, since it stays in the list after another repository shows, and its action
  // carries the folder, so it acts only on that repository.
  public pushAsync(): Promise<boolean> {
    const target: GitWriteTarget | null = this.target();
    if (Object.isNull(target))
      return Promise.resolve(false);
    const { folder, status }: GitWriteTarget = target;
    let offer: GitForcePushOffer | null = null;
    return this.writeAsync(Resources.formatRepositoryAction(Resources.pushLabel, folder), async (at, basedOn) => {
      // Only a push the status already shows as behind is refused with an offer, which then carries where that push would have gone.
      if (!Object.isNull(status.upstream) && status.upstream.behind > 0)
        offer = GitForcePushOffer.of(folder, status, await this.readDestinationAsync(at, status));
      await this.client.pushAsync(at, basedOn, null, target.seenRemote);
    }, true, error => GitViewStateService.pushOffersOf(folder, offer, error), target);
  }

  private static pushOffersOf(folder: string, offer: GitForcePushOffer | null, error: unknown): readonly NotificationAction[] {
    return GitRuntimeClient.failureOf(error)?.gitCode !== GitCode.PushBehind ? [] : [Object.isNull(offer)
      ? new NotificationAction(Resources.fetchOfferLabel, new CommandRun(QualifiedName.parse(Resources.fetchCommand), { [Resources.fetchFolderField]: folder }))
      : new NotificationAction(Resources.forcePushOfferLabel, new CommandRun(QualifiedName.parse(Resources.forcePushChangesCommand), offer.toJson()))];
  }

  // Asks first, naming the branch, its upstream and the commit it leases, as the push-refused notification's Force push does.
  public async offerForcePushAsync(offer: GitForcePushOffer): Promise<void> {
    if (!offer.matches(this.folder(), this.status()))
      return this.notices.warnAsync(Resources.forcePushLabel, Resources.pushMovedMessage);
    await this.target()?.askAsync(async () => {
      const dialog = this.dialogs.open(GitForcePushDialogComponent, ".cancel");
      dialog.componentRef?.setInput("offer", offer);
      const isForced: boolean = await new Promise<boolean>(resolve => dialog.componentInstance?.answered.subscribe(resolve));
      dialog.close();
      return isForced ? true : null;
    }, () => this.forcePushAsync(offer));
  }

  public fetchAsync(): Promise<boolean> {
    return this.writeAsync(Resources.fetchOfferLabel, (folder, basedOn) => this.client.fetchAsync(folder, basedOn));
  }

  public stashAsync(): Promise<boolean> {
    return this.writeAsync(Resources.stashActionTitle, (folder, basedOn) => this.client.stashAsync(folder, null, true, basedOn));
  }

  public stageAllAsync(): Promise<boolean> {
    return this.moveAsync(Resources.stageLabel, t => GitStatusMoves.staged(t, t.entries.map(u => u.path)),
      (folder, basedOn) => this.showingStageAsync(progress => this.client.stageAllAsync(folder, basedOn, progress)), Resources.stageMovedMessage);
  }

  public unstageAllAsync(): Promise<boolean> {
    return this.moveAsync(Resources.unstageLabel, t => GitStatusMoves.unstaged(t, t.entries.map(u => u.path)),
      (folder, basedOn) => this.client.unstageAllAsync(folder, basedOn), Resources.unstageMovedMessage);
  }

  // Creates the branch in the repository the dialog named, also when the view shows another one by the time the person answers.
  public async newBranchAsync(): Promise<void> {
    await this.target()?.askAsync(t => GitNewBranch.askAsync(this.dialogs, Resources.formatHistoryTitle(t.folder)), (asked, name) =>
      this.writeAsync(Resources.createBranchTitle, (folder, basedOn) => this.client.createBranchAsync(folder, name, basedOn, asked.seen), null, undefined, asked));
  }

  public async forcePushAsync(offer: GitForcePushOffer): Promise<boolean> {
    if (!offer.matches(this.folder(), this.status())) {
      await this.notices.warnAsync(Resources.forcePushLabel, Resources.pushMovedMessage);
      return false;
    }
    return this.writeAsync(Resources.forcePushLabel, () => this.client.forcePushAsync(offer.folder, offer.expected, offer.basedOn, offer.destination), true);
  }

  public createBranchAtAsync(name: string, id: string): Promise<boolean> {
    return this.writeAsync(Resources.createBranchTitle, (folder, basedOn) => this.client.createBranchAtAsync(folder, name, id, basedOn));
  }

  public rebaseAsync(onto: string, steps: readonly RebaseStep[], updateRefs: boolean): Promise<boolean> {
    return this.writeAsync(Resources.rebaseTitle, (folder, basedOn) => this.client.rebaseAsync(folder, onto, steps, updateRefs, basedOn));
  }

  public createTagAsync(name: string, id: string): Promise<boolean> {
    return this.writeAsync(Resources.createTagTitle, (folder, basedOn) => this.client.createTagAsync(folder, name, id, basedOn));
  }

  // Amending is for the commit that is the last one when it's turned on: once a status shows another one, or one that can't be amended, it's off again.
  // The field stays empty until the commit's whole message is read, so what is there before, such as a prefix, isn't committed as the message.
  public async setAmendingAsync(amending: boolean): Promise<void> {
    if (!amending) {
      this.endAmending();
      return;
    }
    const folder: string | null = this.folder();
    const head: string | null = this.status()?.head ?? null;
    const amendment: number = ++this.amendments;
    this.amendedHead = head;
    this.amending.set(true);
    if (this.isUntouched())
      this.fillMessage("");
    if (Object.isNull(folder) || Object.isNull(head))
      return;
    try {
      const read: GitCommitMessage = await this.client.commitMessageAsync(folder, head);
      if (amendment === this.amendments && this.isUntouched())
        this.fillMessage(read.message);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        this.errors.handleError(error);
      else if (amendment === this.amendments)
        await this.notices.warnAsync(Resources.amendCommitLabel, GitViewStateService.messageOf(error), GitShownFailure.of(error, folder).actions);
    }
  }

  public cherryPickAsync(id: string): Promise<boolean> {
    return this.writeAsync(Resources.cherryPickLabel, (folder, basedOn) => this.client.cherryPickAsync(folder, id, basedOn));
  }

  public mergeAsync(id: string): Promise<boolean> {
    return this.writeAsync(Resources.mergeLabel, (folder, basedOn) => this.client.mergeAsync(folder, id, basedOn));
  }

  public revertAsync(id: string): Promise<boolean> {
    return this.writeAsync(Resources.revertLabel, (folder, basedOn) => this.client.revertAsync(folder, id, basedOn));
  }

  public pullAsync(): Promise<boolean> {
    return this.writeAsync(Resources.pullLabel, (folder, basedOn) => this.client.pullAsync(folder, basedOn));
  }

  public async followAgainAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder))
      return;
    this.watchFailure.set(null);
    await this.watchAsync(folder);
    await this.refreshAsync();
  }

  // A commit the runtime refuses as Stale says so once the view has read the status again, keeping the message, so the person checks what moved first.
  public commitAsync(message: string): Promise<boolean> {
    return this.saveCommitAsync(message, false);
  }

  private async saveCommitAsync(message: string, pushes: boolean): Promise<boolean> {
    const before = this.status();
    let head: string | null = null;
    let destination: string | null = null;
    const opened: number = this.opened;
    const from: string | null = this.folder();
    const amending: boolean = this.amending();
    const action: string = amending ? Resources.amendCommitLabel : Resources.commitLabel;
    let isMoved: boolean = false;
    const committed: boolean = await this.writeAsync(action, async (folder, basedOn) => {
      if (pushes)
        destination = await this.readDestinationAsync(folder, before);
      try {
        head = await (amending ? this.client.amendAsync(folder, message, basedOn) : this.client.commitAsync(folder, message, basedOn));
      }
      catch (error) {
        isMoved = GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale;
        throw error;
      }
    }, false);
    const isSameOpen: boolean = opened === this.opened;
    if (isMoved)
      await this.notices.warnAsync(this.titleOf(action, from), Resources.commitMovedMessage);
    if (!committed)
      return false;
    if (isSameOpen)
      this.endAmending();
    this.dropCommitted(from, message, isSameOpen);
    const isShown: boolean = isSameOpen && this.folder() === from;
    if (pushes && !Object.isNull(from))
      await this.pushCommittedAsync(from, before, head, destination, isShown);
    return isShown;
  }

  // Null for a repository without a remote, and for a read that fails, which keeps the push back but never the commit.
  private async readDestinationAsync(folder: string, status: GitStatus | null): Promise<string | null> {
    const remote: GitRemote | null = status?.remote ?? null;
    if (Object.isNull(remote))
      return null;
    try {
      return (await this.client.pushDestinationAsync(folder, remote.name)).id;
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      return null;
    }
  }

  // Pushes the commit just made in the repository it was made in, also once the view shows another one, which its status and lists then stay out of.
  // The view stays busy from the read of that repository's status to the end of the push.
  private async pushCommittedAsync(folder: string, before: GitStatus | null, head: string | null, destination: string | null, isShown: boolean): Promise<void> {
    const title: string = Resources.formatRepositoryAction(Resources.pushLabel, folder);
    const warned: string = isShown ? Resources.pushLabel : title;
    await this.holdAsync(title, folder, async () => {
      let after: GitStatus | null = this.status();
      if (!isShown)
        try {
          after = await this.client.statusAsync(folder);
        }
        catch (error) {
          if (!GitRuntimeClient.isFailure(error))
            throw error;
          await this.notices.warnAsync(title, Resources.formatPushLeft(folder));
          return;
        }
      if (Object.isNull(before) || Object.isNull(before.branch) || Object.isNull(before.upstream) || Object.isNull(head)
        || head === before.head || Object.isNull(after) || after.branch !== before.branch || after.head !== head || after.upstream?.name !== before.upstream.name
        || after.upstream.id !== before.upstream.id || after.repository !== before.repository
        || after.remote?.location !== before.remote?.location)
        await this.notices.warnAsync(warned, Resources.pushMovedMessage);
      else if (Object.isNull(destination))
        await this.notices.warnAsync(warned, Resources.pushUnreadMessage);
      else
        await this.tryWriteAsync(title, (at, basedOn) => this.client.pushAsync(at, basedOn, destination), new GitWriteTarget(folder, after), true,
          error => GitViewStateService.pushOffersOf(folder, GitForcePushOffer.of(folder, after, destination), error));
    });
  }

  public async commitAndPushAsync(message: string): Promise<void> {
    await this.saveCommitAsync(message, true);
  }

  public typeMessage(message: string): void {
    this.message.set(message);
    GitCommitDrafts.keep(this.folder(), this.isUntouched() ? "" : message);
  }

  private dropCommitted(folder: string | null, message: string, isSameOpen: boolean): void {
    if (GitCommitDrafts.messageOf(folder).trim() === message.trim())
      GitCommitDrafts.forget(folder);
    if ((isSameOpen || this.folder() === folder) && (this.isUntouched() || this.message().trim() === message.trim()))
      this.fillMessage(this.prefix() ?? "");
  }

  private endAmending(): void {
    this.amendments++;
    this.amending.set(false);
    if (this.isUntouched())
      this.fillMessage(this.prefix() ?? "");
  }

  private isUntouched(): boolean {
    const message: string = this.message();
    return message.length === 0 || message === this.prefilled;
  }

  private fillMessage(message: string): void {
    this.prefilled = message;
    this.message.set(message);
  }

  private async openAsync(folder: string | null): Promise<void> {
    this.opened++;
    this.statusFolder = folder;
    // A stage still running in the repository shown before holds back no change of this one.
    this.isMoving = false;
    this.shownRead = ++this.reads;
    this.branchLoads++;
    this.branches.set(null);
    this.pullHooks.set(null);
    this.failure.set(null);
    this.watchFailure.set(null);
    this.isStatusOld.set(false);
    this.discarded.set(null);
    this.recentActions.set([]);
    this.endAmending();
    this.prefilled = "";
    this.message.set(GitCommitDrafts.messageOf(folder));
    this.diffs.clear();
    if (!Object.isNull(folder)) {
      this.phase.set(GitViewPhase.Loading);
      this.status.set(null);
      void this.watchAsync(folder);
    }
    await this.refreshAsync();
  }

  private async watchAsync(folder: string): Promise<void> {
    const opened: number = this.opened;
    try {
      await this.watch.watchAsync(folder);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      if (GitRuntimeClient.failureOf(error)?.code === FailureCode.NotRepository)
        return;
      this.context.log(Resources.formatWatchFailed(String(error)));
      if (opened === this.opened)
        this.watchFailure.set(GitShownFailure.of(error, folder, Resources.formatWatchFailed(GitViewStateService.messageOf(error))));
    }
  }

  private async unwatchAsync(folder: string): Promise<void> {
    try {
      await this.watch.unwatchAsync(folder);
    }
    catch (error) {
      if (GitRuntimeClient.isFailure(error))
        this.context.log(Resources.formatUnwatchFailed(folder, String(error)));
      else
        this.errors.handleError(error);
    }
  }

  private async readJournalAsync(folder: string): Promise<GitJournal | null> {
    try {
      return await this.client.journalAsync(folder);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      return null;
    }
  }

  private async readStatusAsync(read: number): Promise<void> {
    const folder: string | null = this.folder();
    if (Object.isNull(folder)) {
      this.showNoFolder();
      return;
    }
    this.readFolder.set(folder);
    try {
      const status: GitStatus = await this.client.statusAsync(folder);
      // A later read still under way doesn't drop this answer: a write's refresh shows the status git left before the view takes the next write.
      if (read < this.shownRead)
        return;
      this.shownRead = read;
      this.isStatusOld.set(false);
      if (this.phase() !== GitViewPhase.Ready)
        this.failure.set(null);
      this.show(GitViewPhase.Ready, GitStatusCounts.carried(status, this.status()), this.isCounted() && status.fingerprint === this.status()?.fingerprint);
      void this.loadSigningAsync();
      if (this.countsLines)
        this.count(folder, read);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      // A later read takes over from a failed one, so a write whose read failed stays busy until the newest read answers.
      if (read !== this.reads) {
        if (this.newestRead > read)
          await this.newestReading;
        return;
      }
      // Pages that kept moving, as while an agent edits files, leave the lists shown and read again; a write stays busy until that read answers.
      if (this.phase() === GitViewPhase.Ready && GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale)
        await this.refreshAsync();
      // A status git took too long to read leaves the last one shown, as old, rather than none.
      else if (this.phase() === GitViewPhase.Ready && GitRuntimeClient.failureOf(error)?.code === FailureCode.TimedOut)
        this.isStatusOld.set(true);
      else
        this.showFailure(error);
    }
  }

  // Shows the status the stage or unstage will leave at once, dropping any read under way, and writes behind it: a failed write shows the lists it moved
  // back before its failure, and the refresh after the write shows what git did. A write based on another status than the one shown, as in a repository the view
  // has left, moves nothing shown. A refusal as Stale, by which nothing was staged or unstaged, is told with the message given, or as the runtime tells it when there is none.
  private async moveAsync(action: string, move: (status: GitStatus) => GitStatus, write: (folder: string, basedOn: string) => Promise<void>,
    staleMessage: string | null, target: GitWriteTarget | null = this.target()): Promise<boolean> {
    let refusedIn: string | null = null;
    const isWritten: boolean = await this.writeMovingAsync(action, move, async (folder, basedOn) => {
      try {
        await write(folder, basedOn);
      }
      catch (error) {
        if (GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale)
          refusedIn = folder;
        throw error;
      }
    }, Object.isNull(staleMessage), target);
    if (!Object.isNull(refusedIn) && !Object.isNull(staleMessage))
      await this.notices.warnAsync(this.titleOf(action, refusedIn), staleMessage);
    return isWritten;
  }

  private async writeMovingAsync(action: string, move: (status: GitStatus) => GitStatus, write: (folder: string, basedOn: string) => Promise<void>,
    saysStale: boolean, target: GitWriteTarget | null): Promise<boolean> {
    if (Object.isNull(target) || this.busy() || this.target()?.status !== target.status)
      return await this.writeAsync(action, write, saysStale, undefined, target);
    const shown: GitStatus = target.status;
    const moved: GitStatus = move(shown);
    this.shownRead = ++this.reads;
    this.status.set(moved);
    this.isMoving = true;
    const isWritten: boolean = await this.writeAsync(action, async (folder, basedOn) => {
      try {
        await write(folder, basedOn);
      }
      catch (error) {
        if (this.status() === moved)
          this.status.set(shown);
        throw error;
      }
      finally {
        this.isMoving = false;
      }
    }, saysStale, undefined, target);
    this.isMoving = false;
    return isWritten;
  }

  // Whether the write went through; a refusal or failure posts an error notification titled by the action, also once the view shows another repository.
  // The view stays busy until the status read after the write answers: until then it shows the status the write started from, or the one a stage
  // or unstage moved to, whose fingerprint the runtime would refuse as stale for the next write, such as a Commit clicked as a stage ends.
  private async writeAsync(action: string, write: (folder: string, basedOn: string) => Promise<void>, saysStale: boolean | null = null,
    actionsOf: (error: unknown) => readonly NotificationAction[] = () => [], target: GitWriteTarget | null = this.target()): Promise<boolean> {
    if (Object.isNull(target))
      return false;
    if (this.busy()) {
      await this.sayRunningAsync(this.titleOf(action, target.folder));
      return false;
    }
    return await this.holdAsync(action, target.folder, () => this.tryWriteAsync(action, write, target, saysStale, actionsOf));
  }

  // Keeps the view busy with the action, named with its repository while the view shows another one, until it ends and the status read after it answers,
  // when the view shows that repository then, also after it left it and came back.
  private async holdAsync<T>(action: string, folder: string, run: () => Promise<T>): Promise<T> {
    this.running = action;
    this.writing.set(folder);
    this.busy.set(true);
    if (folder === this.folder())
      this.discarded.set(null);
    try {
      const result: T = await run();
      if (folder === this.folder()) {
        this.branchLoads++;
        this.branches.set(null);
        await this.refreshAsync();
      }
      return result;
    }
    finally {
      this.writing.set(null);
      this.busy.set(false);
    }
  }

  // The action, named with the repository it ran in once the view shows another one; a push's title names it always.
  private titleOf(action: string, folder: string | null): string {
    if (Object.isNull(folder) || folder === this.folder())
      return action;
    const push: string = Resources.formatRepositoryAction(Resources.pushLabel, folder);
    return action === push ? push : Resources.formatRepositoryAction(action, folder);
  }

  // A refusal as Stale is told as saysStale asks, or, when it is null, only once the view shows another repository, since otherwise the lists read again show what moved.
  private async tryWriteAsync(action: string, write: (folder: string, basedOn: string) => Promise<void>, target: GitWriteTarget, saysStale: boolean | null,
    actionsOf: (error: unknown) => readonly NotificationAction[]): Promise<boolean> {
    try {
      await write(target.folder, target.basedOn);
      return true;
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      if (!GitRuntimeClient.isCancelled(error) && ((saysStale ?? target.folder !== this.folder()) || GitRuntimeClient.failureOf(error)?.code !== FailureCode.Stale)) {
        const failed: GitShownFailure = GitShownFailure.of(error, target.folder);
        await this.notices.failAsync(this.titleOf(action, target.folder), failed.message, [...actionsOf(error), ...failed.actions]);
      }
      return false;
    }
  }

  // Reads the shown status again with its line counts, which on a large status take most of a read's time, so the lists show before them.
  // One counted read runs at a time: those asked for while it runs, or while the window is hidden, give way to the last of them, which runs once it ends or the window shows.
  private count(folder: string, read: number): void {
    this.countWanted = { folder, read };
    if (!this.isCounting)
      this.counting = this.countWantedAsync();
  }

  private async countWantedAsync(): Promise<void> {
    this.isCounting = true;
    try {
      while (!Object.isNull(this.countWanted)) {
        await this.client.shownAsync();
        const { folder: wanted, read: wantedRead }: ICountWanted = this.countWanted;
        this.countWanted = null;
        // A read begun since, as by a change told as the window shows, is counted for itself.
        if (wantedRead === this.reads)
          await this.countOnceAsync(wanted, wantedRead);
      }
    }
    finally {
      this.isCounting = false;
    }
  }

  // A failed counted read keeps the lists as the uncounted read showed them; the next refresh counts again.
  private async countOnceAsync(folder: string, read: number): Promise<void> {
    try {
      const status: GitStatus = await this.client.statusAsync(folder, true);
      if (read === this.reads)
        this.show(GitViewPhase.Ready, status, true);
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
    }
  }

  private show(phase: GitViewPhase, status: GitStatus | null, isCounted: boolean = false): void {
    this.phase.set(phase);
    this.status.set(status);
    this.counted.set(isCounted ? status : null);
    if (this.amending() && !Object.isNull(status) && (status.head !== this.amendedHead || !this.canAmend()))
      this.endAmending();
  }

  private showNoFolder(): void {
    const failure: string | null = this.folderFailure();
    this.show(!Object.isNull(failure) ? GitViewPhase.FolderFailed : GitFolder.isLooking() ? GitViewPhase.Loading : GitViewPhase.NoFolder, null);
    this.readFailure.set(Object.isNull(failure) ? null : new GitShownFailure(failure));
  }

  private showFailure(error: unknown): void {
    const failure: GitFailure | null = GitRuntimeClient.failureOf(error);
    this.show(GitViewStateService.phaseOf(failure), null);
    const shown: GitShownFailure = GitShownFailure.of(error, this.folder());
    this.failure.set(shown);
    this.readFailure.set(shown);
    this.gitVersion.set(failure?.gitVersion ?? null);
  }

  private countOf(kind: GitFileGroupKind): number {
    return this.groups().find(t => t.kind === kind)?.rows.length ?? 0;
  }

  private static phaseOf(failure: GitFailure | null): GitViewPhase {
    if (failure?.code === FailureCode.NotRepository)
      return GitViewPhase.NotRepository;
    if (failure?.gitCode === GitCode.FolderUnreadable)
      return GitViewPhase.FolderUnreadable;
    if (failure?.gitCode === GitCode.GitMissing)
      return GitViewPhase.GitMissing;
    if (failure?.gitCode === GitCode.GitTooOld)
      return GitViewPhase.GitTooOld;
    return GitViewPhase.Failed;
  }
}
