/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { CheckpointsNames, CheckpointsService } from "@noldova/checkpoints.protocol";
import { Failure, FailureCode as DesktopCode, ShellClients } from "@noldova/desktop.protocol";
import { type IRuntimePart, type IRuntimePartContext, MethodFailureException, type Migration } from "@noldova/desktop.runtime";
import {
  DiffScopeKind,
  GitAvatar,
  GitAvatarParams,
  GitBranchAtParams,
  GitBranchParams,
  GitBranchRenameParams,
  GitChanged,
  GitCommitParams,
  GitConflictParams,
  GitDiffParams,
  GitCommitDetailParams,
  GitFetchParams,
  GitFileTextsParams,
  GitStashParams,
  GitCloneCancelParams,
  GitCloneParams,
  GitCloneProgress,
  GitCommandOutputParams,
  GitFolderParams,
  GitForcePushParams,
  GitHooks,
  GitGraphParams,
  GitLogParams,
  GitMessageReferencesParams,
  GitNames,
  GitOperationParams,
  GitPathsParams,
  GitPickParams,
  GitPullParams,
  GitPushDestinationParams,
  GitPushParams,
  GitLinesParams,
  GitChangeParams,
  GitTagAtParams,
  GitTagParams,
  GitResetParams,
  GitUndoCommitParams,
  GitUndoCancelParams,
  GitUndoParams,
  GitStageCancelParams,
  GitStageProgress,
  GitUndoProgress,
  ResetMode,
  GitResolveParams,
  GitSaveFileParams,
  type GitStatus,
  GitStatusEntriesParams,
  GitStatusParams,
  GitVisibleParams,
  GitPredictParams,
  GitRebaseCheckParams,
  GitRebaseParams,
  GitRebasePlanParams,
  type JsonValue
} from "@noldova/git.protocol";

import { BranchExistsException } from "./exceptions/branch-exists.exception.ts";
import { ProgramTimedOutException } from "./exceptions/program-timed-out.exception.ts";
import { TagExistsException } from "./exceptions/tag-exists.exception.ts";
import type { IFolderParams } from "./interfaces/i-folder-params.ts";
import type { IGitWrite } from "./interfaces/i-git-write.ts";
import type { INewRepositoryWrite } from "./interfaces/i-new-repository-write.ts";
import type { IJsonAnswer } from "./interfaces/i-json-answer.ts";
import type { IWriteParams } from "./interfaces/i-write-params.ts";
import { ChosenRef } from "./models/chosen-ref.ts";
import { GitPath } from "./models/git-path.ts";
import { HomeFolder } from "./models/home-folder.ts";
import type { RepositoryFolders } from "./models/repository-folders.ts";
import { StatusPages } from "./models/status-pages.ts";
import { StepLog } from "./models/step-log.ts";
import { SystemClock } from "./models/system-clock.ts";
import { Resources } from "./resources.ts";
import { AppDatabases } from "./services/app-databases.ts";
import { BranchAtWriter } from "./services/branch-at.writer.ts";
import { BranchCreateWriter } from "./services/branch-create.writer.ts";
import { BranchSwitchWriter } from "./services/branch-switch.writer.ts";
import { BranchesReader } from "./services/branches.reader.ts";
import { ChangeMonitor } from "./services/change-monitor.ts";
import { CheckoutRisksReader } from "./services/checkout-risks.reader.ts";
import { CommitWriter } from "./services/commit.writer.ts";
import { DiffReader } from "./services/diff.reader.ts";
import { CheckpointStore } from "./services/checkpoint-store.ts";
import { DiscardWriter } from "./services/discard.writer.ts";
import { FetchWriter } from "./services/fetch.writer.ts";
import { StashEntryWriter } from "./services/stash-entry.writer.ts";
import { StashWriter } from "./services/stash.writer.ts";
import { CloneWriter } from "./services/clone.writer.ts";
import { CloneCancel } from "./services/clone-cancel.ts";
import { InitWriter } from "./services/init.writer.ts";
import { FilterOptionsReader } from "./services/filter-options.reader.ts";
import { GitVersionReader } from "./services/git-version.reader.ts";
import { GravatarReader } from "./services/gravatar.reader.ts";
import { HooksReader } from "./services/hooks.reader.ts";
import { KeyQueue } from "./services/key-queue.ts";
import { GraphReader } from "./services/graph.reader.ts";
import { IndexRefresher } from "./services/index-refresher.ts";
import { LogReader } from "./services/log.reader.ts";
import { ProgramRunner } from "./services/program-runner.ts";
import { PickWriter } from "./services/pick.writer.ts";
import { PredictionReader } from "./services/prediction.reader.ts";
import { RebaseCheckReader } from "./services/rebase-check.reader.ts";
import { RebaseWriter } from "./services/rebase.writer.ts";
import { RebasePlanReader } from "./services/rebase-plan.reader.ts";
import { PullWriter } from "./services/pull.writer.ts";
import { PushDestinationReader } from "./services/push-destination.reader.ts";
import { PushWriter } from "./services/push.writer.ts";
import { PushedMessagesReader } from "./services/pushed-messages.reader.ts";
import { ChangeWriter } from "./services/change.writer.ts";
import { LinesWriter } from "./services/lines.writer.ts";
import { RefWriter } from "./services/ref.writer.ts";
import { RepositoryReader } from "./services/repository.reader.ts";
import { RemoteReader } from "./services/remote.reader.ts";
import { RepositoryStatuses } from "./services/repository-statuses.ts";
import { SessionBranches } from "./services/session-branches.ts";
import { StageWriter } from "./services/stage.writer.ts";
import { StatusFingerprint } from "./services/status-fingerprint.ts";
import { StatusReader } from "./services/status.reader.ts";
import { UnstageWriter } from "./services/unstage.writer.ts";
import { WatchTable } from "./services/watch-table.ts";
import { WorktreeTable } from "./services/worktree-table.ts";
import { WorktreeService } from "./services/worktree.service.ts";
import { SharedReads } from "./services/shared-reads.ts";
import { CommitPathReader } from "./services/commit-path.reader.ts";
import { CommitDetailReader } from "./services/commit-detail.reader.ts";
import { CommitMessageReader } from "./services/commit-message.reader.ts";
import { CommitSignatureReader } from "./services/commit-signature.reader.ts";
import { CommitSigningReader } from "./services/commit-signing.reader.ts";
import { RepositoryItemsReader } from "./services/repository-items.reader.ts";
import { RepositoryScanReader } from "./services/repository-scan.reader.ts";
import { WorktreesReader } from "./services/worktrees.reader.ts";
import { WriteRunner } from "./services/write.runner.ts";
import { WriteWork } from "./services/write-work.ts";
import { CommandLog } from "./services/command-log.ts";
import { ConflictReader } from "./services/conflict.reader.ts";
import { FileCopier } from "./services/file-copier.ts";
import { FileTextsReader } from "./services/file-texts.reader.ts";
import { FailureRecorder } from "./services/failure-recorder.ts";
import { FolderWatches } from "./services/folder-watches.ts";
import { MarkerCheckReader } from "./services/marker-check.reader.ts";
import { MessageReferenceReader } from "./services/message-reference.reader.ts";
import { OperationWriter } from "./services/operation.writer.ts";
import { ResolveConflictWriter } from "./services/resolve-conflict.writer.ts";
import { SaveFileWriter } from "./services/save-file.writer.ts";
import { ShownFileCheck } from "./services/shown-file.check.ts";
import { UnfinishedSave } from "./services/unfinished-save.ts";
import { UnfinishedSaves } from "./services/unfinished-saves.ts";
import { GitTools } from "./tools/git-tools.ts";
import { Journal } from "./services/journal.ts";
import { RefSnapshotReader } from "./services/ref-snapshot.reader.ts";
import { ResetWriter } from "./services/reset.writer.ts";
import { StageCancel, StageCancels } from "./services/stage-cancels.ts";
import { UndoCancel, UndoCancels } from "./services/undo-cancels.ts";
import { UndoWriter } from "./services/undo.writer.ts";

export class RuntimePart implements IRuntimePart {
  private context: IRuntimePartContext | null = null;
  private readonly reads: KeyQueue = new KeyQueue();
  private monitor: ChangeMonitor | null = null;
  private pages: StatusPages | null = null;
  private readonly branches: SessionBranches = new SessionBranches();
  private tools: GitTools | null = null;
  private work: WriteWork | null = null;

  public readonly migrations: readonly Migration[] = [WorktreeTable.migration];

  public get isActive(): boolean {
    return !Object.isNull(this.context);
  }

  public async activateAsync(context: IRuntimePartContext): Promise<void> {
    try {
      await this.startAsync(context);
    } catch (error) {
      await this.deactivateAsync();
      throw error;
    }
    this.context = context;
  }

  public async deactivateAsync(): Promise<void> {
    await this.work?.stopAsync();
    this.work = null;
    this.tools?.dispose();
    this.tools = null;
    await this.monitor?.disposeAsync();
    this.monitor = null;
    this.pages?.dispose();
    this.pages = null;
    this.context = null;
  }

  private async startAsync(context: IRuntimePartContext): Promise<void> {
    const commands = new CommandLog();
    const failures = new FailureRecorder(commands);
    const copier = new FileCopier(context, process.platform);
    const runner = new ProgramRunner(context, commands, Resources.gitPlatformOptions[process.platform]);
    const versions = new GitVersionReader(runner);
    const repositories = new RepositoryReader(runner, versions);
    const databases = AppDatabases.of(context.moduleFolder, process.platform);
    const statuses = new StatusReader(runner, databases);
    const diffs = new DiffReader(runner);
    const branches = new BranchesReader(runner, versions);
    const logs = new LogReader(runner);
    const graphs = new GraphReader(runner);
    const messageReferences = new MessageReferenceReader(runner);
    const commitPaths = new CommitPathReader(runner);
    const worktrees = new WorktreesReader(runner);
    const items = new RepositoryItemsReader(runner);
    const details = new CommitDetailReader(runner);
    const commitMessages = new CommitMessageReader(runner);
    const signatures = new CommitSignatureReader(runner);
    const signings = new CommitSigningReader(runner);
    const hooks = new HooksReader(runner, databases);
    const pushDestinations = new PushDestinationReader(runner);
    const conflicts = new ConflictReader(runner, databases, versions);
    const fileTexts = new FileTextsReader(runner, databases);
    const markerChecks = new MarkerCheckReader(runner);
    const home = HomeFolder.ofSystem();
    const scans = new RepositoryScanReader(repositories, home);
    await new WorktreeService(context, runner, databases).reconcileAsync();
    const changed = context.declareEvent(GitNames.changedEvent);
    const statusStopped = context.declareEvent(GitNames.statusStoppedEvent);
    const watches = new WatchTable();
    const unfinishedSaves = new UnfinishedSaves(t => void context.postNotification(t), copier, UnfinishedSave.session, databases);
    const indexes = new IndexRefresher(runner, context);
    await indexes.clearAsync();
    const monitor = new ChangeMonitor(runner, databases, indexes, context.log, top => {
      for (const watch of watches.watchesOf(top))
        changed.publishTo(watch.connection, watch.window, new GitChanged(watch.folder).toJson());
    }, Resources.treeWatchOf(process.platform), home, FolderWatches.of(process.platform), new SystemClock(), top => {
      for (const watch of watches.watchesOf(top))
        statusStopped.publishTo(watch.connection, watch.window, new GitChanged(watch.folder).toJson());
    });
    const showWatched = (): void => watches.shown().forEach((isShown, top) => monitor.setVisible(top, isShown));
    this.monitor = monitor;
    const sharedReads = new SharedReads<IJsonAnswer>(this.reads);
    const sharedStatuses = new SharedReads<GitStatus>(new KeyQueue());
    const pages = new StatusPages();
    this.pages = pages;
    const register = <T extends IFolderParams>(
      name: string,
      parse: (payload: unknown) => T,
      read: (folders: RepositoryFolders, params: T, signal: AbortSignal) => Promise<IJsonAnswer>,
      laneOf: (top: string, params: T) => string = top => `${top}\u0000${name}`): void =>
      context.registerMethod(name, {
        handleAsync: request => failures.answerAsync(name, async () => {
          const params = parse(request.payload);
          const folders = await repositories.readBoundAsync(params);
          const lane = laneOf(folders.top, params);
          return (await sharedReads.runAsync(lane, `${name}\u0000${JSON.stringify(request.payload)}`, request.signal,
            signal => failures.recordAsync(folders.commonGitFolder, () => read(folders, params, signal)))).toJson();
        })
      });
    const readStatusAsync = (folders: RepositoryFolders, signal: AbortSignal): Promise<GitStatus> => monitor.readAsync(folders.top, async () => {
      const mark = monitor.markOf(folders.top);
      try {
        const status = await statuses.readUncountedAsync(folders, signal);
        monitor.observe(folders.top, mark.generation, status.fingerprint);
        monitor.remember(folders.top, mark, status);
        return status;
      } catch (error) {
        if (error instanceof ProgramTimedOutException)
          monitor.noteTimedOut(folders.top);
        throw error;
      }
    });
    register(GitNames.statusMethod, t => GitStatusParams.fromJson(t), async (folders, params, signal) => {
      const uncounted = (params.counted ? monitor.shownOf(folders.top) : null) ?? await sharedStatuses.runAsync(folders.top, GitNames.statusMethod, signal,
        async stop => monitor.recentOf(folders.top) ?? await readStatusAsync(folders, stop));
      const status = params.counted ? await statuses.countAsync(folders, uncounted, signal) : uncounted;

      return pages.firstOf(folders.top, status, params.counted);
    }, (top, params) => params.counted ? top : `${top}\u0000${GitNames.statusMethod}`);
    register(GitNames.statusEntriesMethod, t => GitStatusEntriesParams.fromJson(t),
      async (folders, params) => pages.pageAt(folders.top, params.fingerprint, params.skip));
    const pathsOf = (params: GitDiffParams): readonly string[] => Object.isNull(params.path) ? []
      : Object.isNull(params.originalPath) ? [params.path] : [params.originalPath, params.path];
    register(GitNames.diffMethod, t => GitDiffParams.fromJson(t), (folders, params, signal) => diffs.readAsync(folders.top, params.scope, pathsOf(params), signal));
    register(GitNames.diffTotalsMethod, t => GitDiffParams.fromJson(t), (folders, params, signal) => diffs.countAsync(folders.top, params.scope, signal, pathsOf(params)));
    register(GitNames.branchesMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => branches.readAsync(folders.top, signal));
    register(GitNames.mergedBranchesMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => branches.readMergedAsync(folders.top, signal));
    register(GitNames.remoteTracksMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => branches.readRemoteTracksAsync(folders.top, signal));
    register(GitNames.logMethod, t => GitLogParams.fromJson(t), (folders, params, signal) => logs.readAsync(folders.top, params.limit, signal));
    register(GitNames.graphMethod, t => GitGraphParams.fromJson(t), (folders, params, signal) => graphs.readAsync(folders.top, params.limit, params.skip, signal));
    register(GitNames.messageReferencesMethod, t => GitMessageReferencesParams.fromJson(t),
      (folders, params, signal) => messageReferences.readAsync(folders.top, params.limit, signal));
    register(GitNames.commitPathsMethod, t => GitGraphParams.fromJson(t),
      (folders, params, signal) => commitPaths.readAsync(folders.top, params.limit, params.skip, signal));
    register(GitNames.worktreesMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => worktrees.readAsync(folders.top, signal));
    register(GitNames.repositoryItemsMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => items.readAsync(folders.top, signal));
    register(GitNames.commitDetailMethod, t => GitCommitDetailParams.fromJson(t), (folders, params, signal) => details.readAsync(folders.top, params.id, signal));
    register(GitNames.commitMessageMethod, t => GitCommitDetailParams.fromJson(t), (folders, params, signal) => commitMessages.readAsync(folders.top, params.id, signal));
    register(GitNames.commitSignatureMethod, t => GitCommitDetailParams.fromJson(t), (folders, params, signal) => signatures.readAsync(folders.top, params.id, signal));
    register(GitNames.commitSigningMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => signings.readAsync(folders.top, signal));
    register(GitNames.pullHooksMethod, t => GitFolderParams.fromJson(t),
      async (folders, _params, signal) => new GitHooks(await hooks.readKnownAsync(folders.top, Resources.pullHooks, signal)));
    register(GitNames.pushDestinationMethod, t => GitPushDestinationParams.fromJson(t),
      (folders, params, signal) => pushDestinations.readAsync(folders.top, params.remote, signal));
    const gravatars = new GravatarReader((url, init) => fetch(url, init), context.log);
    context.registerMethod(GitNames.avatarMethod, {
      handleAsync: request => failures.answerAsync(GitNames.avatarMethod, async () => {
        const params = GitAvatarParams.fromJson(request.payload);
        return new GitAvatar(context.settings.read(Resources.gravatarSetting) === false ? null : await gravatars.readAsync(params.email, request.signal)).toJson();
      })
    });
    context.registerMethod(GitNames.scanRepositoriesMethod, {
      handleAsync: request => failures.answerAsync(GitNames.scanRepositoriesMethod, async () => (await scans.readAsync(GitFolderParams.fromJson(request.payload).folder, request.signal)).toJson())
    });
    register(GitNames.conflictMethod, t => GitConflictParams.fromJson(t), (folders, params, signal) => conflicts.readAsync(folders, params.path, signal));
    register(GitNames.fileTextsMethod, t => GitFileTextsParams.fromJson(t), (folders, params, signal) =>
      fileTexts.readDescribedAsync(folders, params.path, params.staged, signal, params.originalPath));
    register(GitNames.markerCheckMethod, t => GitFolderParams.fromJson(t), (folders, _params, signal) => markerChecks.readAsync(folders.top, signal));
    context.publishService(GitNames.repositoriesService, new RepositoryStatuses(repositories, statuses, new RemoteReader(runner),
      new PushedMessagesReader(runner), this.reads));
    context.registerMethod(GitNames.watchMethod, {
      handleAsync: request => failures.answerAsync(GitNames.watchMethod, async () => {
        const params = GitFolderParams.fromJson(request.payload);
        const watch = watches.begin(request.connection, request.window, params.folder);
        let folders: RepositoryFolders;
        let isReftable: boolean;
        try {
          folders = await repositories.readAsync(params.folder);
          isReftable = await repositories.isReftableAsync(folders, request.signal);
        } catch (error) {
          watches.abandon(watch);
          throw error;
        }
        if (watches.complete(watch, folders.top))
          monitor.watch(folders.top, folders.top, folders, isReftable);
        showWatched();
        try {
          await monitor.startedAsync(folders.top);
        } catch (error) {
          watches.drop(folders.top);
          monitor.unwatch(folders.top);
          throw error;
        }
        await unfinishedSaves.tellAsync(folders);
        return null;
      })
    });
    context.registerMethod(GitNames.unwatchMethod, {
      handleAsync: request => failures.answerAsync(GitNames.unwatchMethod, async () => {
        const params = GitFolderParams.fromJson(request.payload);
        const top = watches.remove(request.connection, request.window, params.folder);
        if (!Object.isNull(top))
          monitor.unwatch(top);
        showWatched();
        return null;
      })
    });
    context.registerMethod(GitNames.visibleMethod, {
      handleAsync: request => failures.answerAsync(GitNames.visibleMethod, async () => {
        watches.setVisible(request.connection, request.window, GitVisibleParams.fromJson(request.payload).visible);
        showWatched();
        return null;
      })
    });
    context.onClientClosed(closure => {
      for (const top of watches.removeClient(closure.connection, closure.window))
        monitor.unwatch(top);
      showWatched();
    });
    const snapshots = new RefSnapshotReader(runner, context);
    const journal = new Journal(() => new Date(), () => context.settings.read(Resources.undoHistorySetting));
    const steps = new StepLog(() => performance.now(), line => context.log.write(line));
    const checkpoints = new CheckpointStore(() => context.findService(CheckpointsNames.service, t => CheckpointsService.is(t)));
    register(GitNames.journalMethod, t => GitFolderParams.fromJson(t), async folders => journal.read(folders.commonGitFolder, checkpoints.isAvailable));
    register(GitNames.commandLogMethod, t => GitFolderParams.fromJson(t), async folders => commands.read(folders.commonGitFolder));
    const work = new WriteWork(context);
    this.work = work;
    const writes = new WriteRunner(statuses, snapshots, journal, top => monitor.notifyWriting(top), top => monitor.notifyWritten(top),
      top => checkpoints.isRestoring(top), work, (top, basedOn, signal) => monitor.vouchAsync(top, basedOn, signal));
    const filters = new FilterOptionsReader(runner);
    const risks = new CheckoutRisksReader(hooks, filters);
    const keyOf = (connection: number, progress: string | null): string => JSON.stringify([connection, progress]);
    const windowOf = (client: string, window: number | null): number => {
      if (client !== ShellClients.mainProcess || Object.isNull(window))
        throw new MethodFailureException(new Failure(DesktopCode.Unauthorized, Resources.mainProcessOnly));
      return window;
    };
    context.registerMethod(GitNames.commandOutputMethod, {
      handleAsync: request => failures.answerAsync(GitNames.commandOutputMethod, async () => {
        windowOf(request.client, request.window);
        return commands.readOutput(GitCommandOutputParams.fromJson(request.payload).id)?.toJson() ?? null;
      })
    });
    context.registerMethod(GitNames.loadDiffMethod, {
      handleAsync: request => failures.answerAsync(GitNames.loadDiffMethod, async () => {
        windowOf(request.client, request.window);
        const params = GitDiffParams.fromJson(request.payload);
        const { top } = await repositories.readAsync(params.folder);
        await diffs.loadAsync(top, params.scope, pathsOf(params), request.signal);
        // A document of the file reads its two sides whole.
        if (!Object.isNull(params.path) && params.scope.kind !== DiffScopeKind.Range)
          await fileTexts.loadAsync(top, params.path, params.scope.kind === DiffScopeKind.Staged, request.signal, params.originalPath);
        return null;
      })
    });
    const boundToAsync = async (params: IWriteParams, folders: RepositoryFolders): Promise<() => Promise<void>> =>
      await repositories.boundToAsync(params.folder, folders, params.repository ?? params.seen?.repository ?? null);
    const registerWrite = <T extends IWriteParams>(
      name: string,
      parse: (payload: unknown) => T,
      write: (params: T) => IGitWrite): void =>
      context.registerMethod(name, {
        handleAsync: request => failures.answerAsync(name, async () => {
          if (request.client !== ShellClients.mainProcess || Object.isNull(request.window))
            throw new MethodFailureException(new Failure(DesktopCode.Unauthorized, Resources.mainProcessOnly));
          const params = parse(request.payload);
          const action = write(params);
          let answer: JsonValue = null;
          const folders = await repositories.readBoundAsync(params);
          const bound = await boundToAsync(params, folders);
          await failures.recordAsync(folders.commonGitFolder, () => writes.runAsync(folders, params.basedOn, action, null, request.signal, (after, status, entry) => {
            if (action instanceof DiscardWriter)
              answer = entry.toJson();
            if (action instanceof CommitWriter && !Object.isNull(after.branch) && after.branch === status.branch
              && after.head === after.refs.get(Resources.formatBranchRef(after.branch)))
              answer = after.head;
          }, bound, params.seen ?? null));
          return answer;
        })
      });
    const shownCheckOf = (params: GitPathsParams, staged: boolean): ShownFileCheck | null => {
      const path = params.paths[0];
      return Object.isNull(params.shown) || Object.isUndefined(path) ? null : new ShownFileCheck(fileTexts, path, staged, params.shown);
    };
    const stageProgress = context.declareEvent(GitNames.stageProgressEvent);
    const stageCancels = new StageCancels();
    context.registerMethod(GitNames.stageMethod, {
      handleAsync: request => failures.answerAsync(GitNames.stageMethod, async () => {
        const window = windowOf(request.client, request.window);
        const params = GitPathsParams.fromJson(request.payload);
        const progress = params.progress;
        const onProgress = Object.isNull(progress)
          ? null
          : (done: number, total: number): void => stageProgress.publishTo(request.connection, window, new GitStageProgress(progress, done, total).toJson());
        const cancel = new StageCancel(keyOf(request.connection, progress));
        await stageCancels.runAsync(cancel, async () => {
          const folders = await repositories.readBoundAsync(params);
          const bound = await boundToAsync(params, folders);
          await failures.recordAsync(folders.commonGitFolder, () => writes.runAsync(folders, params.basedOn,
            new StageWriter(runner, hooks, filters, GitPath.namedBy(params), params.all, onProgress, () => cancel.isCancelled, shownCheckOf(params, false),
              StatusFingerprint.listedIn(params.basedOn)), null, request.signal, undefined, bound));
        });
        return null;
      })
    });
    context.registerMethod(GitNames.cancelStageMethod, {
      handleAsync: request => failures.answerAsync(GitNames.cancelStageMethod, async () => {
        windowOf(request.client, request.window);
        stageCancels.cancel(keyOf(request.connection, GitStageCancelParams.fromJson(request.payload).progress));
        return null;
      })
    });
    registerWrite(GitNames.unstageMethod, t => GitPathsParams.fromJson(t), t => new UnstageWriter(runner, hooks, GitPath.namedBy(t), t.all, shownCheckOf(t, true),
      StatusFingerprint.listedIn(t.basedOn)));
    registerWrite(GitNames.discardMethod, t => GitPathsParams.fromJson(t), t => new DiscardWriter(runner, GitPath.namedBy(t), checkpoints, steps, t.all));
    registerWrite(GitNames.createBranchMethod, t => GitBranchParams.fromJson(t), t => new BranchCreateWriter(runner, hooks, t.name, this.branches, null));
    registerWrite(GitNames.switchBranchMethod, t => GitBranchParams.fromJson(t), t => new BranchSwitchWriter(runner, risks, t.name, t.commit, t.remoteBranch));
    registerWrite(GitNames.commitMethod, t => GitCommitParams.fromJson(t), t => new CommitWriter(runner, hooks, t.message));
    registerWrite(GitNames.amendMethod, t => GitCommitParams.fromJson(t), t => new CommitWriter(runner, hooks, t.message, true));
    registerWrite(GitNames.pushMethod, t => GitPushParams.fromJson(t), t => new PushWriter(runner, hooks, this.branches, null, t.destination));
    registerWrite(GitNames.pullMethod, t => GitPullParams.fromJson(t), () => new PullWriter(runner, risks));
    registerWrite(GitNames.cherryPickMethod, t => GitPickParams.fromJson(t), t => new PickWriter(runner, hooks, GitNames.cherryPickMethod, t.id));
    registerWrite(GitNames.createBranchAtMethod, t => GitBranchAtParams.fromJson(t), t => new BranchAtWriter(runner, t.name, t.id));
    registerWrite(GitNames.renameBranchMethod, t => GitBranchRenameParams.fromJson(t),
      t => new RefWriter(runner, GitNames.renameBranchMethod, [...Resources.renameBranchArguments, t.name, t.newName], Resources.branchCommand, new BranchExistsException(t.newName),
        new ChosenRef(Resources.formatBranchRef(t.name), t.commit), [t.name, t.newName]));
    registerWrite(GitNames.deleteBranchMethod, t => GitBranchParams.fromJson(t),
      t => new RefWriter(runner, GitNames.deleteBranchMethod, [...Resources.deleteBranchArguments, t.name], Resources.branchCommand, null,
        new ChosenRef(Resources.formatBranchRef(t.name), t.commit), [t.name]));
    registerWrite(GitNames.createTagMethod, t => GitTagAtParams.fromJson(t),
      t => new RefWriter(runner, GitNames.createTagMethod, [...Resources.createTagArguments, Resources.formatTagRef(t.name), t.id, Resources.noOldValue], Resources.updateRefCommand,
        new TagExistsException(t.name)));
    registerWrite(GitNames.deleteTagMethod, t => GitTagParams.fromJson(t),
      t => new RefWriter(runner, GitNames.deleteTagMethod, [...Resources.deleteTagArguments, Resources.formatTagRef(t.name)], Resources.updateRefCommand, null,
        new ChosenRef(Resources.formatTagRef(t.name), t.commit, true, t.object)));
    registerWrite(GitNames.stageLinesMethod, t => GitLinesParams.fromJson(t), t => new LinesWriter(runner, filters, t.path, t.lines, t.hunks, false));
    registerWrite(GitNames.unstageLinesMethod, t => GitLinesParams.fromJson(t), t => new LinesWriter(runner, filters, t.path, t.lines, t.hunks, true));
    registerWrite(GitNames.stageChangeMethod, t => GitChangeParams.fromJson(t), t => new ChangeWriter(runner, databases, filters, t, false));
    registerWrite(GitNames.unstageChangeMethod, t => GitChangeParams.fromJson(t), t => new ChangeWriter(runner, databases, filters, t, true));
    registerWrite(GitNames.revertMethod, t => GitPickParams.fromJson(t), t => new PickWriter(runner, hooks, GitNames.revertMethod, t.id));
    const undoProgress = context.declareEvent(GitNames.undoProgressEvent);
    const undoCancels = new UndoCancels();
    context.registerMethod(GitNames.undoMethod, {
      handleAsync: request => failures.answerAsync(GitNames.undoMethod, async () => {
        const window = windowOf(request.client, request.window);
        const params = GitUndoParams.fromJson(request.payload);
        const progress = params.progress;
        const cancel = new UndoCancel(keyOf(request.connection, progress), () => {
          if (!Object.isNull(progress))
            undoProgress.publishTo(request.connection, window, new GitUndoProgress(progress).toJson());
        });
        await undoCancels.runAsync(cancel, async () => {
          const folders = await repositories.readAsync(params.folder);
          const bound = await boundToAsync(params, folders);
          await failures.recordAsync(folders.commonGitFolder, () => writes.runAsync(folders, params.basedOn,
            new UndoWriter(runner, databases, snapshots, journal, checkpoints, params.id, () => cancel.beginWriting()), null,
            AbortSignal.any([request.signal, cancel.signal]), undefined, bound));
        });
        return null;
      })
    });
    context.registerMethod(GitNames.cancelUndoMethod, {
      handleAsync: request => failures.answerAsync(GitNames.cancelUndoMethod, async () => {
        windowOf(request.client, request.window);
        undoCancels.cancel(keyOf(request.connection, GitUndoCancelParams.fromJson(request.payload).progress));
        return null;
      })
    });
    registerWrite(GitNames.resetMethod, t => GitResetParams.fromJson(t), t => new ResetWriter(runner, t.mode, t.id));
    registerWrite(GitNames.undoCommitMethod, t => GitUndoCommitParams.fromJson(t), () => new ResetWriter(runner, ResetMode.Soft, null));
    registerWrite(GitNames.forcePushMethod, t => GitForcePushParams.fromJson(t), t => new PushWriter(runner, hooks, this.branches, t.expected, t.destination));
    registerWrite(GitNames.resolveConflictMethod, t => GitResolveParams.fromJson(t),
      t => new ResolveConflictWriter(runner, databases, hooks, filters, t.path, t.resolution, t.text));
    registerWrite(GitNames.saveFileMethod, t => GitSaveFileParams.fromJson(t), t => new SaveFileWriter(copier, databases, t.path, t.text, t.expected));
    registerWrite(GitNames.continueOperationMethod, t => GitOperationParams.fromJson(t), () => new OperationWriter(runner, hooks, GitNames.continueOperationMethod));
    registerWrite(GitNames.abortOperationMethod, t => GitOperationParams.fromJson(t), () => new OperationWriter(runner, hooks, GitNames.abortOperationMethod));
    registerWrite(GitNames.skipOperationMethod, t => GitOperationParams.fromJson(t), () => new OperationWriter(runner, hooks, GitNames.skipOperationMethod));
    const predictions = new PredictionReader(runner, versions, filters);
    register(GitNames.predictMethod, t => GitPredictParams.fromJson(t), (folders, params, signal) => predictions.readAsync(folders.top, params.id, params.action, signal));
    const rebasePlans = new RebasePlanReader(runner);
    register(GitNames.rebasePlanMethod, t => GitRebasePlanParams.fromJson(t), (folders, params, signal) => rebasePlans.readAsync(folders.top, params.onto, signal));
    const rebaseChecks = new RebaseCheckReader(runner, versions, filters);
    register(GitNames.rebaseCheckMethod, t => GitRebaseCheckParams.fromJson(t), (folders, params, signal) => rebaseChecks.readAsync(folders.top, params.onto, params.steps, signal));
    registerWrite(GitNames.mergeMethod, t => GitPickParams.fromJson(t), t => new PickWriter(runner, hooks, GitNames.mergeMethod, t.id));
    registerWrite(GitNames.rebaseMethod, t => GitRebaseParams.fromJson(t), t => new RebaseWriter(runner, hooks, t.onto, t.steps, t.updateRefs));
    registerWrite(GitNames.fetchMethod, t => GitFetchParams.fromJson(t), t => new FetchWriter(runner, t.allRemotes));
    registerWrite(GitNames.stashMethod, t => GitStashParams.fromJson(t), t => new StashWriter(runner, t.message, t.includeUntracked));
    for (const method of [GitNames.stashApplyMethod, GitNames.stashPopMethod, GitNames.stashDropMethod])
      registerWrite(method, t => GitPickParams.fromJson(t), t => new StashEntryWriter(runner, databases, checkpoints, method, t.id));
    const cloneProgress = context.declareEvent(GitNames.cloneProgressEvent);
    const running: Set<CloneCancel> = new Set();
    const registerNew = <T>(name: string, parse: (payload: unknown) => T, progressOf: (params: T) => string | null,
      write: (params: T, connection: number, window: number) => INewRepositoryWrite): void =>
      context.registerMethod(name, {
        handleAsync: request => failures.answerAsync(name, async () => {
          const window = windowOf(request.client, request.window);
          const params = parse(request.payload);
          const entry = new CloneCancel(keyOf(request.connection, progressOf(params)));
          running.add(entry);
          try {
            await writes.runNewAsync(write(params, request.connection, window), t => repositories.readAsync(t), AbortSignal.any([request.signal, entry.signal]));
          } finally {
            running.delete(entry);
          }
          return null;
        })
      });
    registerNew(GitNames.cloneMethod, t => GitCloneParams.fromJson(t), t => t.progress, (t, connection, window) => new CloneWriter(runner, context.log, t.url, t.folder, (phase, percent) => {
      if (!Object.isNull(t.progress))
        cloneProgress.publishTo(connection, window, new GitCloneProgress(t.progress, phase, percent).toJson());
    }));
    registerNew(GitNames.initMethod, t => GitFolderParams.fromJson(t), () => null, t => new InitWriter(runner, repositories, t.folder));
    context.registerMethod(GitNames.cancelCloneMethod, {
      handleAsync: request => failures.answerAsync(GitNames.cancelCloneMethod, async () => {
        windowOf(request.client, request.window);
        const key = keyOf(request.connection, GitCloneCancelParams.fromJson(request.payload).progress);
        for (const entry of running)
          if (entry.key === key)
            entry.cancel();
        return null;
      })
    });
    const tools = new GitTools({
      runner, repositories, statuses, diffs, logs, branchesReader: branches, hooks, filters, reads: this.reads, writes, sessionBranches: this.branches
    });
    this.tools = tools;
    tools.publish(context.tools);
  }
}
