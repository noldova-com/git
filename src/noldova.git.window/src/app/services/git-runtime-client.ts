/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { type IWindowPartContext, RuntimeRequestException, WindowException } from "@noldova/desktop.window";
import { JsonException, type JsonObject } from "@noldova/context.json";
import {
  type ConflictResolution,
  type DiffHunk,
  type DiffScope,
  FailureCode,
  GitCode,
  GitAvatar,
  GitAvatarParams,
  GitBranches,
  GitBranchAtParams,
  GitBranchParams,
  GitBranchRenameParams,
  GitChanged,
  GitCloneCancelParams,
  GitCloneParams,
  GitCloneProgress,
  GitCommandLog,
  GitCommandOutput,
  GitCommandOutputParams,
  GitCommitDetail,
  GitCommitPaths,
  GitCommitSignature,
  GitCommitSigning,
  GitCommitDetailParams,
  GitCommitMessage,
  GitCommitParams,
  GitConflict,
  GitConflictParams,
  GitDiff,
  GitDiffParams,
  GitFailure,
  GitFetchParams,
  GitFileTexts,
  GitFileTextsParams,
  GitStashParams,
  GitFolderParams,
  GitMarkerCheck,
  GitForcePushParams,
  GitGraph,
  GitGraphParams,
  GitHooks,
  GitRepositoryScan,
  GitJournal,
  GitJournalEntry,
  GitOperationParams,
  GitNames,
  GitChangeParams,
  GitLinesParams,
  GitPathsParams,
  GitPickParams,
  GitPredictParams,
  GitPrediction,
  type PredictionAction,
  GitPullParams,
  GitRebaseCheck,
  GitRebaseCheckParams,
  GitRebaseParams,
  GitRebasePlan,
  GitRebasePlanParams,
  type RebaseStep,
  GitPushDestination,
  GitPushDestinationParams,
  GitSeenRepository,
  GitPushParams,
  GitResolveParams,
  GitSaveFileParams, type GitShownFile,
  GitStatus,
  GitStatusEntries,
  GitStatusEntriesParams,
  GitStatusParams,
  GitTagAtParams,
  type GitTag,
  GitTagParams,
  GitUndoCancelParams,
  GitUndoParams,
  GitStageCancelParams,
  GitStageProgress,
  GitUndoProgress,
  GitRemoteTracks,
  GitUndoCommitParams,
  GitVisibleParams,
  GitRepositoryItems, GitWorktrees,
  type JsonValue,
  ProtocolException
} from "@noldova/git.protocol";

import { RequestTooLargeException } from "../exceptions/request-too-large.exception.ts";
import type { GitMissingContent } from "../models/git-missing-content.ts";
import type { GitShownChange } from "../models/git-shown-change.ts";
import { Resources } from "../../resources.ts";

export class GitRuntimeClient {
  private static readonly sameTurnReads: WeakMap<IWindowPartContext, Map<string, Promise<GitStatus>>> = new WeakMap<IWindowPartContext, Map<string, Promise<GitStatus>>>();
  private readonly context: IWindowPartContext;

  public constructor(context: IWindowPartContext) {
    this.context = context;
  }

  public static failureOf(error: unknown): GitFailure | null {
    if (!(error instanceof Error) || !("details" in error))
      return null;
    try {
      return GitFailure.fromJson(error.details);
    }
    catch (failure) {
      if (GitRuntimeClient.isUnreadable(failure))
        return null;
      throw failure;
    }
  }

  public static isNotRepository(error: unknown): boolean {
    return GitRuntimeClient.failureOf(error)?.code === FailureCode.NotRepository;
  }

  public static isFailure(error: unknown): boolean {
    return error instanceof WindowException || error instanceof RequestTooLargeException || GitRuntimeClient.isUnreadable(error);
  }

  // Tells whether a partial clone left out what a read needs, so the person can have it loaded.
  public static isContentMissing(error: unknown): boolean {
    return GitRuntimeClient.failureOf(error)?.gitCode === GitCode.ContentMissing;
  }

  public static isCancelled(error: unknown): boolean {
    return error instanceof RuntimeRequestException && error.code === DesktopCode.Cancelled;
  }

  // Reads the folder's status; only a counted read carries each changed path's line counts, which on a large status take most of its time.
  // Reads asked for in the same turn of the event loop, as every part of the window asks on one git.changed, share one read: each began after the same
  // change, so one answer serves them all, and a read asked for later starts its own.
  public statusAsync(folder: string, counted: boolean = false): Promise<GitStatus> {
    let reads: Map<string, Promise<GitStatus>> | undefined = GitRuntimeClient.sameTurnReads.get(this.context);
    if (Object.isUndefined(reads)) {
      reads = new Map<string, Promise<GitStatus>>();
      GitRuntimeClient.sameTurnReads.set(this.context, reads);
    }
    const key: string = `${folder}\u0000${String(counted)}`;
    const shared: Promise<GitStatus> | undefined = reads.get(key);
    if (!Object.isUndefined(shared))
      return shared;
    const read: Promise<GitStatus> = this.readStatusAsync(folder, counted);
    const turn: Map<string, Promise<GitStatus>> = reads;
    turn.set(key, read);
    queueMicrotask(() => turn.delete(key));
    return read;
  }

  private async readStatusAsync(folder: string, counted: boolean): Promise<GitStatus> {
    for (let attempt = 1; ; attempt++) {
      const status = GitStatus.fromJson(await this.context.requestAsync(GitNames.statusMethod, new GitStatusParams(folder, counted).toJson()));
      try {
        return await this.restOfAsync(folder, status);
      } catch (error) {
        if (attempt >= Resources.statusReadAttempts || GitRuntimeClient.failureOf(error)?.code !== FailureCode.Stale)
          throw error;
      }
    }
  }

  public async branchesAsync(folder: string): Promise<GitBranches> {
    return GitBranches.fromJson(await this.context.requestAsync(GitNames.branchesMethod, new GitFolderParams(folder).toJson()));
  }

  public async commitDetailAsync(folder: string, id: string): Promise<GitCommitDetail> {
    return GitCommitDetail.fromJson(await this.context.requestAsync(GitNames.commitDetailMethod, new GitCommitDetailParams(folder, id).toJson()));
  }

  public async commitMessageAsync(folder: string, id: string): Promise<GitCommitMessage> {
    return GitCommitMessage.fromJson(await this.context.requestAsync(GitNames.commitMessageMethod, new GitCommitDetailParams(folder, id).toJson()));
  }

  public async commitSignatureAsync(folder: string, id: string): Promise<GitCommitSignature> {
    return GitCommitSignature.fromJson(await this.context.requestAsync(GitNames.commitSignatureMethod, new GitCommitDetailParams(folder, id).toJson()));
  }

  public async commitSigningAsync(folder: string): Promise<GitCommitSigning> {
    return GitCommitSigning.fromJson(await this.context.requestAsync(GitNames.commitSigningMethod, new GitFolderParams(folder).toJson()));
  }

  public async remoteTracksAsync(folder: string): Promise<GitRemoteTracks> {
    return GitRemoteTracks.fromJson(await this.context.requestAsync(GitNames.remoteTracksMethod, new GitFolderParams(folder).toJson()));
  }

  public async repositoryItemsAsync(folder: string): Promise<GitRepositoryItems> {
    return GitRepositoryItems.fromJson(await this.context.requestAsync(GitNames.repositoryItemsMethod, new GitFolderParams(folder).toJson()));
  }

  public async scanRepositoriesAsync(folder: string): Promise<GitRepositoryScan> {
    return GitRepositoryScan.fromJson(await this.context.requestAsync(GitNames.scanRepositoriesMethod, new GitFolderParams(folder).toJson()));
  }

  public async worktreesAsync(folder: string): Promise<GitWorktrees> {
    return GitWorktrees.fromJson(await this.context.requestAsync(GitNames.worktreesMethod, new GitFolderParams(folder).toJson()));
  }

  public async graphAsync(folder: string, limit: number, skip: number): Promise<GitGraph> {
    return GitGraph.fromJson(await this.context.requestAsync(GitNames.graphMethod, new GitGraphParams(folder, limit, skip).toJson()));
  }

  public async commitPathsAsync(folder: string, limit: number, skip: number): Promise<GitCommitPaths> {
    return GitCommitPaths.fromJson(await this.context.requestAsync(GitNames.commitPathsMethod, new GitGraphParams(folder, limit, skip).toJson()));
  }

  public async avatarAsync(email: string): Promise<GitAvatar> {
    return GitAvatar.fromJson(await this.context.requestAsync(GitNames.avatarMethod, new GitAvatarParams(email).toJson()));
  }

  public async pullHooksAsync(folder: string): Promise<GitHooks> {
    return GitHooks.fromJson(await this.context.requestAsync(GitNames.pullHooksMethod, new GitFolderParams(folder).toJson()));
  }

  // Reads a mark of where a push to the remote goes now, which a later push then refuses to differ from.
  public async pushDestinationAsync(folder: string, remote: string): Promise<GitPushDestination> {
    return GitPushDestination.fromJson(await this.context.requestAsync(GitNames.pushDestinationMethod, new GitPushDestinationParams(folder, remote).toJson()));
  }

  // Reads the diff of every changed file, or of the one file at the path.
  public async diffAsync(folder: string, scope: DiffScope, path: string | null = null, originalPath: string | null = null): Promise<GitDiff> {
    return GitDiff.fromJson(await this.context.requestAsync(GitNames.diffMethod, new GitDiffParams(folder, scope, path, undefined, originalPath).toJson()));
  }

  public async loadDiffAsync(content: GitMissingContent, signal: AbortSignal): Promise<void> {
    await this.context.requestAsync(GitNames.loadDiffMethod, new GitDiffParams(content.folder, content.scope, content.path, undefined, content.originalPath).toJson(), signal);
  }

  public async stageAsync(folder: string, paths: readonly string[], basedOn: string, progress: string | null = null, pathBytes: readonly string[] | null = null,
    repository: string | null = null, shown: GitShownFile | null = null): Promise<void> {
    await this.requestPathsAsync(GitNames.stageMethod, new GitPathsParams(folder, paths, basedOn, false, progress, undefined, pathBytes, repository, shown));
  }

  public async stageAllAsync(folder: string, basedOn: string, progress: string | null = null): Promise<void> {
    await this.requestPathsAsync(GitNames.stageMethod, new GitPathsParams(folder, [], basedOn, true, progress));
  }

  public async unstageAllAsync(folder: string, basedOn: string): Promise<void> {
    await this.requestPathsAsync(GitNames.unstageMethod, new GitPathsParams(folder, [], basedOn, true));
  }

  public async unstageAsync(folder: string, paths: readonly string[], basedOn: string, pathBytes: readonly string[] | null = null,
    repository: string | null = null, shown: GitShownFile | null = null): Promise<void> {
    await this.requestPathsAsync(GitNames.unstageMethod, new GitPathsParams(folder, paths, basedOn, false, null, undefined, pathBytes, repository, shown));
  }

  public async discardAsync(folder: string, paths: readonly string[], basedOn: string): Promise<GitJournalEntry | null> {
    return GitRuntimeClient.recordedOf(await this.requestPathsAsync(GitNames.discardMethod, new GitPathsParams(folder, paths, basedOn)));
  }

  public async discardAllAsync(folder: string, basedOn: string): Promise<GitJournalEntry | null> {
    return GitRuntimeClient.recordedOf(await this.requestPathsAsync(GitNames.discardMethod, new GitPathsParams(folder, [], basedOn, true)));
  }

  public async predictAsync(folder: string, id: string, action: PredictionAction): Promise<GitPrediction> {
    return GitPrediction.fromJson(await this.context.requestAsync(GitNames.predictMethod, new GitPredictParams(folder, id, action).toJson()));
  }

  public async rebasePlanAsync(folder: string, onto: string): Promise<GitRebasePlan> {
    return GitRebasePlan.fromJson(await this.context.requestAsync(GitNames.rebasePlanMethod, new GitRebasePlanParams(folder, onto).toJson()));
  }

  public async rebaseCheckAsync(folder: string, onto: string, steps: readonly RebaseStep[]): Promise<GitRebaseCheck> {
    return GitRebaseCheck.fromJson(await this.context.requestAsync(GitNames.rebaseCheckMethod, new GitRebaseCheckParams(folder, onto, steps).toJson()));
  }

  public async rebaseAsync(folder: string, onto: string, steps: readonly RebaseStep[], updateRefs: boolean, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.rebaseMethod, new GitRebaseParams(folder, onto, steps, updateRefs, basedOn).toJson());
  }

  public async commandLogAsync(folder: string): Promise<GitCommandLog> {
    return GitCommandLog.fromJson(await this.context.requestAsync(GitNames.commandLogMethod, new GitFolderParams(folder).toJson()));
  }

  // Null once the runtime no longer keeps what the command printed.
  public async commandOutputAsync(id: string): Promise<GitCommandOutput | null> {
    const answer: JsonValue = await this.context.requestAsync(GitNames.commandOutputMethod, new GitCommandOutputParams(id).toJson());
    return Object.isNull(answer) ? null : GitCommandOutput.fromJson(answer);
  }

  public async journalAsync(folder: string): Promise<GitJournal> {
    return GitJournal.fromJson(await this.context.requestAsync(GitNames.journalMethod, new GitFolderParams(folder).toJson()));
  }

  public async undoAsync(folder: string, id: string, basedOn: string, progress: string | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.undoMethod, new GitUndoParams(folder, id, basedOn, undefined, progress).toJson());
  }

  public async cancelStageAsync(progress: string): Promise<void> {
    await this.context.requestAsync(GitNames.cancelStageMethod, new GitStageCancelParams(progress).toJson());
  }

  public async cancelUndoAsync(progress: string): Promise<void> {
    await this.context.requestAsync(GitNames.cancelUndoMethod, new GitUndoCancelParams(progress).toJson());
  }

  public async stageLinesAsync(folder: string, path: string, lines: readonly number[], hunks: readonly DiffHunk[], basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.stageLinesMethod, new GitLinesParams(folder, path, lines, hunks, basedOn).toJson());
  }

  public async unstageLinesAsync(folder: string, path: string, lines: readonly number[], hunks: readonly DiffHunk[], basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.unstageLinesMethod, new GitLinesParams(folder, path, lines, hunks, basedOn).toJson());
  }

  public async stageChangeAsync(folder: string, path: string, change: GitShownChange, basedOn: string, repository: string | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.stageChangeMethod, GitRuntimeClient.changeParamsOf(folder, path, change, basedOn, repository).toJson());
  }

  public async unstageChangeAsync(folder: string, path: string, change: GitShownChange, basedOn: string, repository: string | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.unstageChangeMethod, GitRuntimeClient.changeParamsOf(folder, path, change, basedOn, repository).toJson());
  }

  public async createBranchAsync(folder: string, name: string, basedOn: string, seen: GitSeenRepository | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.createBranchMethod, new GitBranchParams(folder, name, basedOn, undefined, null, seen).toJson());
  }

  public async switchBranchAsync(folder: string, name: string, basedOn: string, commit: string | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.switchBranchMethod, new GitBranchParams(folder, name, basedOn, undefined, commit).toJson());
  }

  // Switches to a branch of the list the person saw, held to its commit there: the local one of the name, or else the remote's they chose, such as `origin/topic`, also one
  // the list hasn't, which the runtime part then looks for or refuses.
  public async switchListedBranchAsync(folder: string, name: string, basedOn: string, listed: GitBranches | null, remoteBranch: string | null = null): Promise<void> {
    const remote: string | null = remoteBranch === name || listed?.branches.includes(name) === true ? null : remoteBranch;
    const commit: string | null = Object.isNull(remote) ? GitRuntimeClient.tipOf(listed, name) : listed?.remoteTips.find(t => t.branch === remote)?.id ?? null;
    await this.context.requestAsync(GitNames.switchBranchMethod,
      new GitBranchParams(folder, name, basedOn, undefined, commit, null, remote).toJson());
  }

  public static tipOf(listed: GitBranches | null, name: string): string | null {
    return listed?.tips.find(t => t.branch === name)?.id ?? null;
  }

  public async commitAsync(folder: string, message: string, basedOn: string): Promise<string | null> {
    const result = await this.context.requestAsync(GitNames.commitMethod, new GitCommitParams(folder, message, basedOn).toJson());
    return Object.isString(result) ? result : null;
  }

  public async amendAsync(folder: string, message: string, basedOn: string): Promise<string | null> {
    const result = await this.context.requestAsync(GitNames.amendMethod, new GitCommitParams(folder, message, basedOn).toJson());
    return Object.isString(result) ? result : null;
  }

  public async pushAsync(folder: string, basedOn: string, destination: string | null = null, seen: GitSeenRepository | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.pushMethod, new GitPushParams(folder, basedOn, undefined, destination, seen).toJson());
  }

  public async undoCommitAsync(folder: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.undoCommitMethod, new GitUndoCommitParams(folder, basedOn).toJson());
  }

  public async forcePushAsync(folder: string, expected: string, basedOn: string, destination: string | null): Promise<void> {
    await this.context.requestAsync(GitNames.forcePushMethod, new GitForcePushParams(folder, expected, basedOn, undefined, destination).toJson());
  }

  public async stashAsync(folder: string, message: string | null, includeUntracked: boolean, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.stashMethod, new GitStashParams(folder, message, includeUntracked, basedOn).toJson());
  }

  public async fetchAsync(folder: string, basedOn: string, allRemotes: boolean = false): Promise<void> {
    await this.context.requestAsync(GitNames.fetchMethod, new GitFetchParams(folder, basedOn, allRemotes).toJson());
  }

  public async pullAsync(folder: string, basedOn: string, seen: GitSeenRepository | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.pullMethod, new GitPullParams(folder, basedOn, undefined, seen).toJson());
  }

  public async createBranchAtAsync(folder: string, name: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.createBranchAtMethod, new GitBranchAtParams(folder, name, id, basedOn).toJson());
  }

  public async renameBranchAsync(folder: string, name: string, newName: string, basedOn: string, commit: string | null): Promise<void> {
    await this.context.requestAsync(GitNames.renameBranchMethod, new GitBranchRenameParams(folder, name, newName, basedOn, undefined, commit).toJson());
  }

  public async deleteBranchAsync(folder: string, name: string, basedOn: string, commit: string | null): Promise<void> {
    await this.context.requestAsync(GitNames.deleteBranchMethod, new GitBranchParams(folder, name, basedOn, undefined, commit).toJson());
  }

  public async createTagAsync(folder: string, name: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.createTagMethod, new GitTagAtParams(folder, name, id, basedOn).toJson());
  }

  public async deleteTagAsync(folder: string, tag: GitTag, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.deleteTagMethod, new GitTagParams(folder, tag.name, basedOn, undefined, tag.id, tag.object).toJson());
  }

  public async applyStashAsync(folder: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.stashApplyMethod, new GitPickParams(folder, id, basedOn).toJson());
  }

  public async popStashAsync(folder: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.stashPopMethod, new GitPickParams(folder, id, basedOn).toJson());
  }

  public async dropStashAsync(folder: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.stashDropMethod, new GitPickParams(folder, id, basedOn).toJson());
  }

  public async cherryPickAsync(folder: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.cherryPickMethod, new GitPickParams(folder, id, basedOn).toJson());
  }

  public async mergeAsync(folder: string, id: string, basedOn: string, seen: GitSeenRepository | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.mergeMethod, new GitPickParams(folder, id, basedOn, undefined, seen).toJson());
  }

  public async revertAsync(folder: string, id: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.revertMethod, new GitPickParams(folder, id, basedOn).toJson());
  }

  public async conflictAsync(folder: string, path: string): Promise<GitConflict> {
    return GitConflict.fromJson(await this.context.requestAsync(GitNames.conflictMethod, new GitConflictParams(folder, path).toJson()));
  }

  public async fileTextsAsync(folder: string, path: string, staged: boolean, originalPath: string | null = null, repository: string | null = null): Promise<GitFileTexts> {
    return GitFileTexts.fromJson(await this.context.requestAsync(GitNames.fileTextsMethod,
      new GitFileTextsParams(folder, path, staged, undefined, originalPath, repository).toJson()));
  }

  public async saveFileAsync(folder: string, path: string, text: string, expected: string, basedOn: string, repository: string | null = null): Promise<void> {
    await this.context.requestAsync(GitNames.saveFileMethod, new GitSaveFileParams(folder, path, text, expected, basedOn, undefined, repository).toJson());
  }

  public async markerCheckAsync(folder: string): Promise<GitMarkerCheck> {
    return GitMarkerCheck.fromJson(await this.context.requestAsync(GitNames.markerCheckMethod, new GitFolderParams(folder).toJson()));
  }

  public async resolveConflictAsync(folder: string, path: string, resolution: ConflictResolution, text: string | null, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.resolveConflictMethod, new GitResolveParams(folder, path, resolution, text, basedOn).toJson());
  }

  public async continueOperationAsync(folder: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.continueOperationMethod, new GitOperationParams(folder, basedOn).toJson());
  }

  public async abortOperationAsync(folder: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.abortOperationMethod, new GitOperationParams(folder, basedOn).toJson());
  }

  public async skipOperationAsync(folder: string, basedOn: string): Promise<void> {
    await this.context.requestAsync(GitNames.skipOperationMethod, new GitOperationParams(folder, basedOn).toJson());
  }

  public async watchAsync(folder: string): Promise<void> {
    await this.context.requestAsync(GitNames.watchMethod, new GitFolderParams(folder).toJson());
  }

  public async cloneAsync(url: string, folder: string, progress: string): Promise<void> {
    await this.context.requestAsync(GitNames.cloneMethod, new GitCloneParams(url, folder, progress).toJson());
  }

  public async cancelCloneAsync(progress: string): Promise<void> {
    await this.context.requestAsync(GitNames.cancelCloneMethod, new GitCloneCancelParams(progress).toJson());
  }

  public async initAsync(folder: string): Promise<void> {
    await this.context.requestAsync(GitNames.initMethod, new GitFolderParams(folder).toJson());
  }

  public onCloneProgress(listener: (progress: GitCloneProgress) => void): () => void {
    return this.context.onEvent(GitNames.cloneProgressEvent, (payload: JsonValue) => {
      let progress: GitCloneProgress;
      try {
        progress = GitCloneProgress.fromJson(payload);
      }
      catch (error) {
        if (!GitRuntimeClient.isUnreadable(error))
          throw error;
        this.context.log(Resources.formatCloneProgressRefused(String(error)));
        return;
      }
      listener(progress);
    });
  }

  public onStageProgress(listener: (progress: GitStageProgress) => void): () => void {
    return this.context.onEvent(GitNames.stageProgressEvent, (payload: JsonValue) => {
      let progress: GitStageProgress;
      try {
        progress = GitStageProgress.fromJson(payload);
      }
      catch (error) {
        if (!GitRuntimeClient.isUnreadable(error))
          throw error;
        this.context.log(Resources.formatStageProgressRefused(String(error)));
        return;
      }
      listener(progress);
    });
  }

  public onUndoProgress(listener: (progress: GitUndoProgress) => void): () => void {
    return this.context.onEvent(GitNames.undoProgressEvent, (payload: JsonValue) => {
      let progress: GitUndoProgress;
      try {
        progress = GitUndoProgress.fromJson(payload);
      }
      catch (error) {
        if (!GitRuntimeClient.isUnreadable(error))
          throw error;
        this.context.log(Resources.formatUndoProgressRefused(String(error)));
        return;
      }
      listener(progress);
    });
  }

  public async setVisibleAsync(visible: boolean): Promise<void> {
    await this.context.requestAsync(GitNames.visibleMethod, new GitVisibleParams(visible).toJson());
  }

  public async unwatchAsync(folder: string): Promise<void> {
    await this.context.requestAsync(GitNames.unwatchMethod, new GitFolderParams(folder).toJson());
  }

  // While the window is hidden a changed folder is told once it shows again, so nothing is read for a window nobody sees.
  public onChanged(listener: (folder: string) => void): () => void {
    const waiting: Set<string> = new Set<string>();
    const show = (): void => {
      if (document.hidden)
        return;
      const folders: readonly string[] = [...waiting];
      waiting.clear();
      folders.forEach(listener);
    };
    document.addEventListener(Resources.visibilityChangeEvent, show);
    const unlisten: () => void = this.onFolder(GitNames.changedEvent, folder => {
      if (document.hidden)
        waiting.add(folder);
      else
        listener(folder);
    });
    return () => {
      document.removeEventListener(Resources.visibilityChangeEvent, show);
      unlisten();
    };
  }

  // Ends once the window shows, at once when it does already.
  public shownAsync(): Promise<void> {
    if (!document.hidden)
      return Promise.resolve();
    return new Promise<void>((resolve: () => void) => {
      const show = (): void => {
        if (document.hidden)
          return;
        document.removeEventListener(Resources.visibilityChangeEvent, show);
        resolve();
      };
      document.addEventListener(Resources.visibilityChangeEvent, show);
    });
  }

  // Hears that git took too long to read a watched folder's status, so its changes aren't followed for now.
  public onStatusStopped(listener: (folder: string) => void): () => void {
    return this.onFolder(GitNames.statusStoppedEvent, listener);
  }

  private onFolder(event: string, listener: (folder: string) => void): () => void {
    return this.context.onEvent(event, (payload: JsonValue) => {
      let folder: string;
      try {
        folder = GitChanged.fromJson(payload).folder;
      }
      catch (error) {
        if (!GitRuntimeClient.isUnreadable(error))
          throw error;
        this.context.log(Resources.formatChangedRefused(String(error)));
        return;
      }
      listener(folder);
    });
  }

  // Refuses a request whose JSON passes the frame Noldova Desktop carries, as paths of control characters, each six bytes escaped, can; one fingerprint
  // can't be split across requests.
  private async requestPathsAsync(method: string, params: GitPathsParams): Promise<JsonValue> {
    const json: JsonObject = params.toJson();
    if (new TextEncoder().encode(JSON.stringify(json)).length > Resources.requestBytesMaximum)
      throw new RequestTooLargeException();
    return await this.context.requestAsync(method, json);
  }

  private static recordedOf(answer: JsonValue): GitJournalEntry | null {
    return Object.isNull(answer) ? null : GitJournalEntry.fromJson(answer);
  }

  private static changeParamsOf(folder: string, path: string, change: GitShownChange, basedOn: string, repository: string | null): GitChangeParams {
    const { lines, original, modified } = change;
    return new GitChangeParams(folder, path, lines.originalStart, lines.originalEnd, lines.modifiedStart, lines.modifiedEnd, original, modified, basedOn, undefined, repository);
  }

  private static isUnreadable(error: unknown): boolean {
    return error instanceof JsonException || error instanceof ProtocolException;
  }

  private async restOfAsync(folder: string, status: GitStatus): Promise<GitStatus> {
    const entries = [...status.entries];
    for (let more = status.more; more;) {
      const page = GitStatusEntries.fromJson(await this.context.requestAsync(GitNames.statusEntriesMethod,
        new GitStatusEntriesParams(folder, status.fingerprint, entries.length).toJson()));
      for (const entry of page.entries)
        entries.push(entry);
      more = page.more;
    }

    return status.more ? new GitStatus(status.branch, status.head, status.upstream, entries, status.truncated, status.fingerprint, status.operation, status.remote,
      status.uncheckedLfsFiles, status.fetchedAt, false, undefined, status.repository) : status;
  }
}
