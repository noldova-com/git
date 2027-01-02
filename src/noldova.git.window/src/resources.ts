/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { ClonePhase, type ConflictKind, type DiffScopeKind, type FileChange, type FileState, type GitPrediction, LineEndChange, type OperationKind, PredictionOutcome, type RebaseAction, type RebaseCheckOutcome,
  RemoteTransport, SignatureState, type SigningFormat } from "@noldova/git.protocol";
import { FileChangeKind, ThreadStatus } from "@noldova/git.hosting.protocol";
import type { IconName } from "@noldova/ui.components.angular";

import { GitPullRequestState } from "./app/enums/git-pull-request-state.ts";
import { GitAgentState } from "./app/enums/git-agent-state.ts";
import { GitFileGroupKind } from "./app/enums/git-file-group-kind.ts";
import { GitFormatKind } from "./app/enums/git-format-kind.ts";
import { GitHostFeature } from "./app/enums/git-host-feature.ts";
import { GitHistoryAction } from "./app/enums/git-history-action.ts";
import { GitFileLayout } from "./app/enums/git-file-layout.ts";
import type { GitResolvedBy } from "./app/enums/git-resolved-by.ts";
import { GitWorkspaceView } from "./app/enums/git-workspace-view.ts";
import { GitHistoryToolbar } from "./app/models/git-history-toolbar.ts";
import { GitWorkspaceViewLabel } from "./app/models/git-workspace-view-label.ts";

export class Resources {
  public static readonly maximumPathLength: number = 4_096;
  public static readonly absolutePathPattern: RegExp = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/u;
  public static readonly folderProvided: string = "This window already has a Git folder provider; unregister it before providing another.";
  public static readonly windowInactive: string = "Git's window part isn't active in this window, so the Dashboard has no Git to show.";
  public static readonly blankFolder: string = "the folder is blank";
  public static readonly relativeFolder: string = "the folder isn't an absolute path";

  public static readonly viewName: string = "git.view";
  public static readonly gitModule: string = "git";
  public static readonly qualifiedNameSeparator: string = ".";
  public static readonly actionFailedKind: string = "actionFailed";
  public static readonly actionWarningKind: string = "actionWarning";
  public static readonly actionDoneKind: string = "actionDone";
  public static readonly undoCommitPushedTitle: string = "The last commit is already on the branch's upstream, so undoing it would change pushed history.";
  public static readonly undoCommitNoCommitTitle: string = "The branch has no commit yet.";
  public static readonly resolveConflictTitle: string = "Resolve conflict";
  public static readonly continueOperationTitle: string = "Continue";
  public static readonly abortOperationTitle: string = "Abort";
  public static readonly skipOperationTitle: string = "Skip";
  public static readonly switchBranchTitle: string = "Switch branch";
  public static readonly createBranchTitle: string = "Create branch";
  public static readonly stashActionTitle: string = "Stash";
  public static readonly createTagTitle: string = "Create tag";
  public static readonly renameBranchTitle: string = "Rename branch";
  public static readonly deleteBranchTitle: string = "Delete branch";
  public static readonly deleteTagTitle: string = "Delete tag";
  public static readonly applyStashTitle: string = "Apply stash";
  public static readonly popStashTitle: string = "Pop stash";
  public static readonly dropStashTitle: string = "Drop stash";
  public static readonly viewTitle: string = "Git";
  public static readonly viewIcon: IconName = "account_tree";
  public static readonly viewDefaultGroup: number = 0;
  public static readonly viewDefaultOrder: number = 20;
  public static readonly accountsPage: string = "git.accounts";
  public static readonly accountsTitle: string = "Accounts and hosts";
  public static readonly accountsIntro: string = "Tokens stay in the system's secure store. Each host's features appear only where that host has them.";
  public static readonly addAccount: string = "Add an account";
  public static readonly addAccountIcon: IconName = "add";
  public static readonly manageAccountIcon: IconName = "more_horiz";
  public static readonly noHosts: string = "No host module is on, so there is no account to add.";
  public static readonly featuresTitle: string = "What each host can do";
  public static readonly featureYesIcon: IconName = "check";
  public static readonly featureNoIcon: IconName = "remove";
  public static readonly featureYes: string = "Yes";
  public static readonly featureNo: string = "No";
  public static readonly accountInput: string = "account";
  public static readonly chosenAccountInput: string = "chosen";
  public static readonly dialogTitleInput: string = "title";
  public static readonly accountRowPrefix: string = "git.account.";
  public static readonly hostFeatures: readonly GitHostFeature[] = Object.values(GitHostFeature);
  public static readonly hostFeatureTitles: Readonly<Record<GitHostFeature, string>> = {
    [GitHostFeature.PullRequests]: "Pull requests",
    [GitHostFeature.VotesAndPolicies]: "Votes and policies",
    [GitHostFeature.BuildsOnCommits]: "Builds on commits",
    [GitHostFeature.WorkItems]: "Work items",
    [GitHostFeature.BranchFromItem]: "Branch from item",
    [GitHostFeature.AutoComplete]: "Auto-complete",
    [GitHostFeature.CloneList]: "Clone from a list"
  };
  public static readonly getGitAddress: string = "https://git-scm.com/downloads";
  public static readonly focusableSelector: string = "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";
  public static readonly focusedSelector: string = ":focus";
  public static readonly focusRowSelector: string = "[data-focus-row]";
  public static readonly focusNoticeSelector: string = "[role=alert], [role=status]";
  public static readonly focusRestSelector: string = "[data-focus-rest]";
  public static readonly fileSegmentSelector: string = ":scope > .segments > :is(.files, .run)";
  public static readonly rowButtonFocusedSelector: string = ":scope > :is(.name, .folder):focus";
  public static readonly keyboardFocusOrigin: string = "keyboard";
  public static readonly disabledAttribute: string = "disabled";
  public static readonly linkNotOpened: string = "The page couldn't be opened; the app's log has the details.";
  public static readonly slash: string = "/";
  public static readonly dot: string = ".";
  // Stands in a text for bytes that aren't UTF-8.
  public static readonly replacementCharacter: string = String.fromCodePoint(0xfffd);
  public static readonly ellipsis: string = "…";
  public static readonly folderTailLength: number = 12;
  public static readonly shownFilesMaximum: number = 3;
  public static readonly shortHeadLength: number = 7;

  public static readonly branchIconPath: string = "M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z";
  public static readonly menuClosedIcon: IconName = "keyboard_arrow_down";
  public static readonly menuOpenIcon: IconName = "keyboard_arrow_up";
  public static readonly pushIcon: IconName = "arrow_upward";
  public static readonly pullIcon: IconName = "arrow_downward";
  public static readonly publishIcon: IconName = "cloud_upload";
  public static readonly stageIcon: IconName = "add";
  public static readonly unstageIcon: IconName = "remove";
  public static readonly discardIcon: IconName = "undo";
  public static readonly discardLabel: string = "Discard";
  public static readonly discardChangesLabel: string = "Discard changes";
  public static readonly discardTitle: string = "Discard changes?";
  public static readonly undoLabel: string = "Undo";
  public static readonly discardedIcon: IconName = "restore_page";
  public static readonly undoingIcon: IconName = "progress_activity";
  public static readonly stagingIcon: IconName = "progress_activity";
  public static readonly stagingFiles: string = "Staging files.";
  public static readonly stageStopping: string = "Stopping once git has staged the files it is adding now.";
  // How long a stage runs before the view shows its progress, so a quick stage never flashes it.
  public static readonly stageProgressDelayMilliseconds: number = 1_000;
  public static readonly undoRunning: string = "Undoing. Cancel stops it before it changes anything.";
  public static readonly undoWriting: string = "Undoing. It's changing the repository now, so it can't be cancelled.";
  public static readonly commitIcon: IconName = "check";
  public static readonly expandIcon: IconName = "keyboard_arrow_down";
  public static readonly collapseIcon: IconName = "keyboard_arrow_up";
  public static readonly wrapIcon: IconName = "wrap_text";
  public static readonly mergeIcon: IconName = "merge";
  public static readonly failureIcon: IconName = "error";
  public static readonly plainRemoteIcon: IconName = "dns";
  public static readonly noFolderIcon: IconName = "folder_off";
  public static readonly folderUnreadableIcon: IconName = "lock";
  public static readonly gitMissingIcon: IconName = "error";
  public static readonly gitTooOldIcon: IconName = "warning";
  public static readonly watchFailedIcon: IconName = "sync_problem";
  public static readonly statusOldIcon: IconName = "history";
  public static readonly openLinkIcon: IconName = "open_in_new";
  public static readonly createBranchIcon: IconName = "add";
  public static readonly currentBranchIcon: IconName = "check";

  public static readonly switchBranchLabel: string = "Switch or create a branch";
  public static readonly publishLabel: string = "Publish branch";
  public static readonly pushLabel: string = "Push";
  public static readonly pullLabel: string = "Pull";
  public static readonly pullDescription: string = "Fetches and fast-forwards only";
  public static readonly noUpstream: string = "No upstream yet";
  public static readonly stageAllLabel: string = "Stage all";
  public static readonly unstageAllLabel: string = "Unstage all";
  public static readonly discardAllLabel: string = "Discard all";
  public static readonly stageLabel: string = "Stage";
  public static readonly unstageLabel: string = "Unstage";
  public static readonly showDiffLabel: string = "Show the diff";
  public static readonly hideDiffLabel: string = "Hide the diff";
  public static readonly stageHunkLabel: string = "Stage hunk";
  public static readonly unstageHunkLabel: string = "Unstage hunk";
  public static readonly wrapLinesLabel: string = "Wrap lines";
  public static readonly unwrapLinesLabel: string = "Don't wrap lines";
  public static readonly messageLabel: string = "Commit message";
  public static readonly messagePlaceholder: string = "Message";
  public static readonly commitLabel: string = "Commit";
  public static readonly stageMovedMessage: string = "The repository changed since this list was shown, so nothing was staged. Check the list and try again.";
  public static readonly unstageMovedMessage: string = "The repository changed since this list was shown, so nothing was unstaged. Check the list and try again.";
  public static readonly commitMovedMessage: string = "The changes moved since the view showed them, so nothing was committed. Check them and commit again.";
  public static readonly branchPickerLabel: string = "Find or name a branch";
  public static readonly localBranchesLabel: string = "Local branches";
  public static readonly remoteBranchesLabel: string = "Remote branches";
  public static readonly createBranchPrompt: string = "Create branch from here…";
  public static readonly noDiff: string = "Git shows no lines for this file.";
  public static readonly binaryDiff: string = "Binary file: no lines to show.";
  public static readonly diffCut: string = "The diff is cut short here.";
  public static readonly loadingDiff: string = "Reading the diff…";
  public static readonly contentMissing: string = "This content isn't on your computer yet, since the repository was cloned without all of it.";
  public static readonly loadContentLabel: string = "Load it";
  public static readonly loadingContent: string = "Loading…";
  public static readonly noStatus: string = "The Git view has no status to read a diff against.";
  public static readonly noNewlineAtEnd: string = "\\ No newline at end of file";
  public static readonly addedPrefix: string = "+";
  public static readonly removedPrefix: string = "-";
  public static readonly contextPrefix: string = " ";
  public static readonly tokenClassPrefix: string = "token-";
  public static readonly requestTooLarge: string = "These files' names are too long to send together. Choose fewer files.";
  public static readonly listCut: string = "Git listed only part of this folder's changes.";
  public static formatUncheckedLfs(count: number): string {
    return count === 1
      ? "One Git LFS file wasn't checked against its pointer, so it may show as changed when it isn't."
      : `${Resources.formatCountStart(count)} Git LFS files weren't checked against their pointers, so they may show as changed when they aren't.`;
  }
  public static readonly noChanges: string = "No changes";
  public static readonly dismissLabel: string = "Dismiss";

  public static readonly noFolderHeading: string = "No folder";
  public static readonly noFolderText: string = "Open a folder to see its Git state.";
  public static readonly notRepositoryHeading: string = "Not a Git repository";
  public static readonly removeLabel: string = "Remove";
  public static readonly folderUnreadableHeading: string = "Can't read this folder";
  public static readonly gitMissingHeading: string = "Git isn't installed";
  public static readonly gitMissingText: string = "The Git view uses the Git on your computer. Install Git 2.39 or newer, then select Check again.";
  public static readonly gitTooOldText: string = "The Git view needs Git 2.39 or newer. Update the Git on your computer, then select Check again.";
  public static readonly failedHeading: string = "Git couldn't read this folder";
  public static readonly folderFailedHeading: string = "The app's folder couldn't be read";
  public static readonly getGitLabel: string = "Get Git";
  public static readonly checkAgainLabel: string = "Check again";
  public static readonly statusOldText: string = "Git took too long to read the changes, so these may be old.";
  public static readonly visibilityChangeEvent: string = "visibilitychange";

  public static readonly ssh: string = "SSH";
  public static readonly https: string = "HTTPS";
  public static readonly filePath: string = "a file path";
  public static readonly otherTransport: string = "its own transport";

  public static readonly stateLetters: Readonly<Record<FileState, string>> = {
    Unmodified: "", Ignored: "I", Modified: "M", TypeChanged: "T", Added: "A", Deleted: "D", Renamed: "R", Copied: "C", Untracked: "U"
  };

  public static readonly conflictLetter: string = "!";

  public static readonly conflictKinds: Readonly<Record<ConflictKind, string>> = {
    BothModified: "Both changed", BothAdded: "Both added", BothDeleted: "Both deleted", AddedByUs: "Added by us", AddedByThem: "Added by them",
    DeletedByUs: "Deleted by us", DeletedByThem: "Deleted by them"
  };

  public static readonly operations: Readonly<Record<OperationKind, string>> = {
    Merge: "Merging", Rebase: "Rebasing", CherryPick: "Cherry-picking", Revert: "Reverting"
  };

  public static readonly groupTitles: Readonly<Record<GitFileGroupKind, string>> = {
    [GitFileGroupKind.Conflicts]: "Conflicts", [GitFileGroupKind.Staged]: "Staged", [GitFileGroupKind.Changes]: "Changes"
  };

  public static formatMoreChips(count: number): string {
    return `+${count}`;
  }

  public static formatMoreChipsTitle(titles: readonly string[]): string {
    return titles.join(Resources.listSeparator);
  }

  public static formatRenameLabel(branch: string): string {
    return `New name for ${branch}`;
  }

  public static formatFolderTooLong(maximum: number): string {
    return `the folder has more than ${maximum} characters`;
  }

  public static formatCloneProgressRefused(reason: string): string {
    return `The Clone dialog ignored a progress event it could not read: ${reason}`;
  }

  public static formatStageProgressRefused(reason: string): string {
    return `The Git view ignored a stage's progress event it could not read: ${reason}`;
  }

  public static formatUndoProgressRefused(reason: string): string {
    return `The Git view ignored an undo's progress event it could not read: ${reason}`;
  }

  public static formatStageCancelFailed(reason: string): string {
    return `The Git view couldn't cancel the stage: ${reason}`;
  }

  public static formatUndoCancelFailed(reason: string): string {
    return `The Git view couldn't cancel the undo: ${reason}`;
  }

  public static formatChangedRefused(reason: string): string {
    return `The Git view ignored a change event it could not read: ${reason}`;
  }

  public static formatSigningFailed(reason: string): string {
    return `The Git view couldn't read how commits are signed: ${reason}`;
  }

  public static readonly signingNotes: Readonly<Record<SigningFormat, string>> = {
    OpenPgp: "Signed with a GPG key", Ssh: "Signed with SSH key", X509: "Signed with an X.509 certificate"
  };

  public static formatPullHooksFailed(reason: string): string {
    return `The Git view couldn't read the hooks a pull runs: ${reason}`;
  }

  public static formatPullHooks(hooks: readonly string[] | null): string {
    if (Object.isNull(hooks))
      return Resources.pullDescription;
    return `${Resources.pullDescription}. Hooks that may run: ${hooks.length === 0 ? "None" : hooks.join(", ")}`;
  }

  public static formatWatchFailed(reason: string): string {
    return `Changes made outside the Git view aren't followed, since the folder couldn't be watched: ${reason}`;
  }

  public static formatVisibilityFailed(reason: string): string {
    return `The Git runtime couldn't be told whether the window shows: ${reason}`;
  }

  public static formatStatusBarWatchFailed(folder: string, reason: string): string {
    return `The status bar doesn't follow changes made outside the window in ${folder}, since it couldn't be watched: ${reason}`;
  }

  public static formatStatusBarUnwatchFailed(folder: string, reason: string): string {
    return `The status bar couldn't stop watching ${folder}: ${reason}`;
  }

  public static formatStatusBarReadFailed(folder: string, reason: string): string {
    return `The status bar couldn't read ${folder}: ${reason}`;
  }

  public static readonly undoTaken: string = "Edit → Undo doesn't undo Git's last write in this window, as another part of the window already provides its undo.";

  public static formatUndoReadFailed(folder: string, reason: string): string {
    return `Undo couldn't read the last write of ${folder}: ${reason}`;
  }

  public static formatUnwatchFailed(folder: string, reason: string): string {
    return `The Git view couldn't stop watching ${folder}: ${reason}`;
  }

  public static formatFolderFailed(reason: string): string {
    return `The Git view shows no folder, since the app's folder could not be read: ${reason}`;
  }

  public static formatPullRequestsClaimFailed(reason: string): string {
    return `The repository panel passed over a host's pull requests, since its claim failed: ${reason}`;
  }

  public static formatAgentWorktrees(count: number): string {
    return count === 1 ? "1 worktree" : `${count} worktrees`;
  }

  public static formatOpenPullRequests(open: number, hasMore: boolean, failing: number): string {
    if (open === 0)
      return Resources.noPullRequest;
    const count: string = hasMore ? `${open}+` : `${open}`;
    return failing > 0 ? `${count} · ${failing} failing` : count;
  }

  public static formatOpenPullRequestsTitle(open: number, hasMore: boolean, failing: number): string {
    const count: string = `${open}${hasMore ? "+" : ""} open ${open === 1 && !hasMore ? "pull request" : "pull requests"}`;
    return failing > 0 ? `${count}, ${failing} with failing checks` : count;
  }

  public static formatRateLimited(hostName: string, until: string): string {
    return `${hostName}'s rate limit for this account is used up until ${until}.`;
  }

  public static formatRateLimitedNote(until: string): string {
    return `Request limit used up until ${until}`;
  }

  public static formatPullRequestsHost(hostName: string, count: number): string {
    return count > Resources.shownPullRequests ? `${hostName} · ${Resources.shownPullRequests}+` : hostName;
  }

  public static formatPullRequestRowText(label: string, title: string): string {
    return `${label}${Resources.peopleSeparator}${title}`;
  }

  public static formatPullRequestNote(failing: number, pending: number, approvals: number, isDraft: boolean): string {
    if (failing > 0)
      return `${failing} failing`;
    if (pending > 0)
      return Resources.pullRequestsRunning;
    if (approvals > 0)
      return approvals === 1 ? "1 review" : `${approvals} reviews`;
    return isDraft ? Resources.pullRequestsDraft : "";
  }

  public static formatAccountRowTitle(host: string): string {
    return `${host} account`;
  }

  public static formatAccountRowNote(host: string): string {
    return `Sign in to ${host}, see who is signed in, and sign out.`;
  }

  public static formatSignInTitle(host: string): string {
    return `Sign in to ${host}`;
  }

  public static formatManageAccount(host: string): string {
    return `Manage the ${host} account`;
  }

  public static formatHostRowFailed(reason: string): string {
    return `The Git view shows the plain remote line, since a host row's claim failed: ${reason}`;
  }

  public static formatCommitPrefixFailed(reason: string): string {
    return `The commit message starts without a host's prefix, since its answer failed: ${reason}`;
  }

  public static formatFolderUnreadableText(folder: string): string {
    return `Your account doesn't have permission to open this folder, ${folder}.`;
  }

  public static formatLookingBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository. Looking for repositories under it…`;
  }

  public static formatNotInside(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository. Open a folder inside a repository, or initialize one here.`;
  }

  public static formatChooseBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository. Choose from the repositories under it.`;
  }

  public static formatNoneBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository, and no folder under it holds one. Open a folder inside a repository, or initialize one here.`;
  }

  public static formatNoneInFirstBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository, and none of the first 10,000 folders under it holds one. Open a folder further down, or one inside a repository.`;
  }

  public static formatScanFailedBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository. Open a folder inside a repository, or use Add repository on the Dashboard to look for the ones under it.`;
  }

  public static formatUnreadableBelow(folder: string): string {
    return `This folder, ${folder}, isn't inside a Git repository, and Git can't read the folders under it. Open a folder inside a repository.`;
  }

  public static formatPush(ahead: number): string {
    return ahead === 0 ? Resources.pushLabel : `${Resources.pushLabel} ${ahead}`;
  }

  public static formatPushTo(ahead: number, destination: string): string {
    return ahead === 0 ? `${Resources.pushLabel} to ${destination}` : `${Resources.formatPush(ahead)} ${ahead === 1 ? "commit" : "commits"} to ${destination}`;
  }

  public static formatPushOtherName(ahead: number, branch: string, upstream: string): string {
    return `${Resources.formatPush(ahead)} won't run: ${branch} tracks ${upstream}, a branch of another name`;
  }

  public static formatPull(behind: number): string {
    return behind === 0 ? Resources.pullLabel : `${Resources.pullLabel} ${behind}`;
  }

  public static formatAheadBehind(ahead: number, behind: number): string {
    return `↑${ahead} ahead · ↓${behind} behind`;
  }

  public static formatUpstreamGone(name: string): string {
    return `${name} is gone from its remote`;
  }

  public static formatCommitTo(repository: string): string {
    return `Commit to ${repository}`;
  }

  public static formatCommit(files: number): string {
    return `${Resources.commitLabel} ${files} ${files === 1 ? "file" : "files"}`;
  }

  public static formatConflictHint(files: number, operation: OperationKind): string {
    return `Resolve the ${Resources.formatCount(files)} conflicted ${files === 1 ? "file" : "files"} to commit the ${Resources.operationNouns[operation]}.`;
  }

  public static formatLooseConflicts(branch: string | null): string {
    return Object.isNull(branch) ? "Resolving conflicts" : `Resolving conflicts on ${branch}`;
  }

  public static formatOperation(operation: string, from: string | null, into: string | null): string {
    const target: string = into ?? "this branch";
    return Object.isNull(from) ? `${operation} into ${target}` : `${operation} ${from} into ${target}`;
  }

  public static readonly resolveConflictsLabel: string = "Resolve conflicts";

  public static formatOperationReady(kind: OperationKind): string {
    return `Nothing is in conflict. ${Resources.continueLabels[kind]} when you're ready.`;
  }

  public static formatConflictText(files: number): string {
    return files === 0
      ? `${Resources.allResolvedText} Commit to finish.`
      : `${Resources.formatCountStart(files)} ${files === 1 ? "file has conflicts. Resolve it" : "files have conflicts. Resolve them"}, or abort.`;
  }

  public static formatSwitchBranch(name: string): string {
    return `${Resources.switchBranchLabel}, ${name}`;
  }

  public static formatHistoryOptionId(list: number, index: number): string {
    return `git-history-${list}-option-${index}`;
  }

  public static formatBranchOptionId(index: number): string {
    return `git-branch-option-${index}`;
  }

  public static formatBranchItemKey(kind: string, title: string): string {
    return `${kind}:${title}`;
  }

  public static formatCreateBranch(name: string): string {
    return `Create branch ${name}`;
  }

  public static formatPlainRemote(name: string, host: string, transport: string): string {
    return `${name} is a plain Git server (${host} over ${transport}): no pull requests or checks to show.`;
  }

  public static formatGitTooOldHeading(version: string | null): string {
    return Object.isNull(version) ? "Your Git is too old" : `Git ${version} is too old`;
  }

  public static formatMoreFiles(count: number): string {
    return `and ${Resources.formatCount(count)} more`;
  }

  public static formatStage(path: string): string {
    return `${Resources.stageLabel} ${path}`;
  }

  public static formatDiscard(path: string): string {
    return `${Resources.discardChangesLabel} to ${path}`;
  }

  public static formatDiscardTracked(path: string, undoable: boolean): string {
    return `The changes to ${path} in the working folder will be lost, and it goes back to what is staged. ${Resources.undoNoteOf(undoable)}`;
  }

  public static formatDiscardUntracked(path: string, undoable: boolean): string {
    return `${path} isn't tracked, so discarding deletes it. ${Resources.undoNoteOf(undoable)}`;
  }

  public static formatDiscardFolder(folder: string, files: number, undoable: boolean): string {
    return `The changes to the ${Resources.formatFileCount(files)} in ${folder} will be lost: each goes back to what is staged, or is deleted if it isn't tracked. ${Resources.undoNoteOf(undoable)}`;
  }

  public static formatDiscardUntrackedFolder(folder: string, files: number, undoable: boolean): string {
    return `The ${Resources.formatFileCount(files)} in ${folder} ${files === 1 ? "isn't" : "aren't"} tracked, so discarding deletes ${files === 1 ? "it" : "them"}. ${Resources.undoNoteOf(undoable)}`;
  }

  public static formatStaging(done: number, total: number): string {
    return `Staging ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${total === 1 ? "file" : "files"}.`;
  }

  public static formatDropEdits(path: string): string {
    return `If you close this diff, you lose the unsaved edits to ${path}.`;
  }

  public static formatSaveFailure(reason: string): string {
    return `Not saved. ${reason}`;
  }

  public static formatOnlyChange(change: string): string {
    return `Only ${change}.`;
  }

  public static formatChangeSentence(change: string): string {
    return `${change.charAt(0).toUpperCase()}${change.slice(1)}.`;
  }

  public static formatKinds(kinds: readonly GitFormatKind[]): string {
    return kinds.map(t => Resources.formatKindTexts[t]).join(Resources.wordsSeparator);
  }

  public static formatRowTooltip(path: string, change: string): string {
    return `${path}: ${change}`;
  }

  // Several kinds are joined with "or", since each of the files changed in one of them at least.
  public static formatOnlyKinds(files: number, kinds: readonly GitFormatKind[]): string {
    const words: string = kinds.length === 1 ? `the ${Resources.formatKinds(kinds)}` : Resources.formatKindPlurals(kinds);
    return `Only ${words} changed in ${Resources.formatFileCount(files)}.`;
  }

  public static formatRestoreTitle(files: number): string {
    return `${Resources.restoreLabel} ${Resources.formatFileCount(files)}?`;
  }

  public static formatRestore(files: number, kinds: readonly GitFormatKind[], undoable: boolean): string {
    const what: string = files === 1 ? `its ${Resources.formatKindNames.format(kinds.map(t => Resources.formatKindTexts[t]))}` : `their ${Resources.formatKindPlurals(kinds)}`;
    return `${Resources.formatCountStart(files)} ${files === 1 ? "file" : "files"} in the working folder ${files === 1 ? "goes" : "go"} back to what is staged. Only ${what} changed. `
      + Resources.undoNoteOf(undoable);
  }

  private static formatKindPlurals(kinds: readonly GitFormatKind[]): string {
    return Resources.formatKindAlternatives.format(kinds.map(t => Resources.formatKindPluralTexts[t]));
  }

  // Every change of the working folder: how many files go back to what is staged, and how many new files are deleted.
  public static formatDiscardAll(files: number, untracked: number, undoable: boolean): string {
    const every: string = files === 1 ? "the one file" : files === 2 ? "both files" : `all ${Resources.formatCount(files)} files`;
    if (untracked === 0)
      return `The changes to ${every} in the working folder will be lost: each goes back to what is staged. ${Resources.undoNoteOf(undoable)}`;
    if (untracked === files)
      return `${every.charAt(0).toUpperCase()}${every.slice(1)} in the working folder ${files === 1 ? "is" : "are"} new, so discarding deletes ${files === 1 ? "it" : "them"}. `
        + Resources.undoNoteOf(undoable);
    return `The changes to ${every} in the working folder will be lost: the tracked ones go back to what is staged, and the ${Resources.formatCount(untracked)} new `
      + `${untracked === 1 ? "file is" : "files are"} deleted. ${Resources.undoNoteOf(undoable)}`;
  }

  private static formatFileCount(files: number): string {
    return `${Resources.formatCount(files)} ${files === 1 ? "file" : "files"}`;
  }

  public static formatDiscarded(paths: readonly string[]): string {
    return paths.length === 1 ? `Discarded the changes to ${paths.join("")}.` : `Discarded the changes to ${Resources.formatCount(paths.length)} files.`;
  }

  private static undoNoteOf(undoable: boolean): string {
    return undoable ? "A checkpoint is kept, so you can undo it." : "This can't be undone.";
  }

  public static formatStageLines(count: number): string {
    return count === 1 ? "Stage 1 line" : `Stage ${count} lines`;
  }

  public static formatUnstageLines(count: number): string {
    return count === 1 ? "Unstage 1 line" : `Unstage ${count} lines`;
  }

  public static formatUnstage(path: string): string {
    return `${Resources.unstageLabel} ${path}`;
  }

  public static formatRowKey(group: GitFileGroupKind, path: string): string {
    return `${group}:${path}`;
  }

  public static formatFolderKey(folder: string): string {
    return `folder:${folder}`;
  }

  public static formatDiffKey(fingerprint: string, scope: DiffScopeKind, path: string): string {
    return `${fingerprint}:${scope}:${path}`;
  }

  public static formatHunk(oldStart: number, oldCount: number, newStart: number, newCount: number, header: string): string {
    const range = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    return header.length === 0 ? range : `${range} ${header}`;
  }

  public static readonly historyDocumentName: string = "git.history";
  public static readonly trailingSeparatorsPattern: RegExp = /[\\/]+$/u;
  public static readonly folderSeparatorPattern: RegExp = /[\\/]/u;
  public static readonly driveOnlyPattern: RegExp = /^[A-Za-z]:$/u;
  public static readonly trailingSlashesPattern: RegExp = /(?<=.)\/+$/su;
  public static readonly caseInsensitivePlatformPattern: RegExp = /Windows|Macintosh/u;
  public static readonly windowsPlatformPattern: RegExp = /Windows/u;
  public static readonly graphPageSize: number = 2000;
  public static readonly graphReadLimit: number = 5000;
  public static readonly graphBufferPixels: number = 1200;
  public static readonly fileBufferPixels: number = 1200;
  public static readonly firstRowStrideRem: number = 1.625;
  public static readonly rowStride: string = "calc(var(--nol-row-height) + var(--nol-row-gap))";
  public static readonly fileRunDrawnMaximum: number = 200;
  public static readonly statusReadAttempts: number = 3;
  public static readonly requestBytesMaximum: number = 16 * 1024 * 1024 - 64 * 1024;
  public static readonly graphLoadAhead: number = 200;
  public static readonly openHistoryCommand: string = "git.openHistory";
  public static readonly openHistoryTitle: string = "Open history";
  public static readonly historyIcon: IconName = "history";

  public static formatOpenHistoryFailed(folder: string, reason: string): string {
    return `The Git view couldn't open the history of ${folder}: ${reason}`;
  }

  public static readonly graphColorCount: number = 8;
  public static readonly centringRenders: number = 5;
  public static readonly graphLanePixels: number = 16;
  public static readonly graphLaneOffsetPixels: number = 14;
  public static readonly graphDotPixels: number = 5;
  public static readonly graphHeadRingPixels: number = 6;
  public static readonly graphHeadDotPixels: number = 3;
  public static readonly graphMinimumPixels: number = 80;
  public static readonly graphMaximumLanes: number = 16;
  public static readonly changesId: string = "0".repeat(40);
  public static readonly historyLoading: string = "Reading the history\u2026";
  public static readonly historyEmpty: string = "No commits yet.";
  public static readonly historyFailed: string = "The history couldn't be read.";
  public static readonly shortIdLength: number = 7;
  public static readonly objectIdPattern: RegExp = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
  public static readonly mergedNamePattern: RegExp = /^Merge (?:remote-tracking branch|branch|tag) '([^']+)'/u;

  public static formatCommitNotLoaded(id: string): string {
    return `Commit ${id.slice(0, Resources.shortIdLength)} isn't among the history's loaded commits.`;
  }
  public static readonly historyTitleFallback: string = "History";
  public static readonly historyListLabel: string = "Commits";
  public static readonly arrowDownKey: string = "ArrowDown";
  public static readonly arrowUpKey: string = "ArrowUp";
  public static readonly localBranchIcon: IconName = "computer";
  public static readonly remoteBranchIcon: IconName = "cloud";
  public static readonly tagIcon: IconName = "sell";
  public static readonly detachedHeadIcon: IconName = "adjust";
  public static readonly headRevision: string = "HEAD";
  public static readonly listSeparator: string = ", ";
  public static readonly rowChipLimit: number = 2;
  public static readonly historyOneChipRem: number = 44;
  public static readonly dateLocale: string = "en-US";
  public static readonly ageNow: string = "now";
  public static readonly ageYesterday: string = "Yesterday";
  public static readonly avatarColors: readonly string[] = ["default", "teal", "amber", "violet", "green", "pink", "cyan", "orange"];
  public static readonly columnRefs: string = "Branch or tag";
  public static readonly columnGraph: string = "Graph";
  public static readonly columnMessage: string = "Message";
  public static readonly columnAuthor: string = "Author";
  public static readonly columnDate: string = "Date";
  public static readonly historyToolbars: readonly GitHistoryToolbar[] = [
    new GitHistoryToolbar("Undo", [GitHistoryAction.UndoCommit]),
    new GitHistoryToolbar("Sync", [GitHistoryAction.Fetch, GitHistoryAction.Pull, GitHistoryAction.Push]),
    new GitHistoryToolbar("Branch", [GitHistoryAction.Branch, GitHistoryAction.Stash]),
    new GitHistoryToolbar("Terminal", [GitHistoryAction.Terminal])
  ];
  public static readonly historyActionLabels: Readonly<Record<GitHistoryAction, string>> = {
    [GitHistoryAction.UndoCommit]: "Undo commit",
    [GitHistoryAction.Redo]: "Redo",
    [GitHistoryAction.Fetch]: "Fetch",
    [GitHistoryAction.Pull]: "Pull",
    [GitHistoryAction.Push]: "Push",
    [GitHistoryAction.Branch]: "Branch",
    [GitHistoryAction.Stash]: "Stash",
    [GitHistoryAction.Terminal]: "Terminal"
  };
  public static readonly historyActionIcons: Readonly<Record<GitHistoryAction, IconName>> = {
    [GitHistoryAction.UndoCommit]: "undo",
    [GitHistoryAction.Redo]: "redo",
    [GitHistoryAction.Fetch]: "download",
    [GitHistoryAction.Pull]: "arrow_downward",
    [GitHistoryAction.Push]: "arrow_upward",
    [GitHistoryAction.Branch]: "call_split",
    [GitHistoryAction.Stash]: "inventory_2",
    [GitHistoryAction.Terminal]: "terminal"
  };
  public static readonly labeledHistoryActions: readonly GitHistoryAction[] = Object.values(GitHistoryAction).filter(t => t !== GitHistoryAction.Redo);
  public static readonly historyLabelsRem: number = 60;
  public static readonly historyToolbarGapRem: number = 0.25;
  public static readonly historyMoreRem: number = 2.75;
  public static readonly filterPlaceholder: string = "Filter: author, path, message";
  public static readonly notBuiltYet: string = "Not built yet";
  public static readonly toolbarLabel: string = "History actions";

  public static readonly repositoryViewName: string = "git.repository";
  public static readonly repositoryViewTitle: string = "Repository";
  public static readonly repositoryViewIcon: IconName = "folder";
  public static readonly repositoryViewDefaultGroup: number = 0;
  public static readonly repositoryViewDefaultOrder: number = 20;
  public static readonly workspacesViewName: string = "git.workspaces";
  public static readonly workspacesViewDefaultGroup: number = 0;
  public static readonly workspacesViewDefaultOrder: number = 10;
  public static readonly repositoryLabel: string = "Repository";
  public static readonly fetchAllLabel: string = "Fetch all";
  public static readonly fetchAllRemotesTitle: string = "Fetch all: every remote of this repository";
  public static readonly changesLabel: string = "Changes";
  public static readonly historyLabel: string = "History";
  public static readonly readingBranches: string = "Reading the branches";
  public static readonly readingRepository: string = "Reading the repository";
  public static readonly branchesLabel: string = "Branches";
  public static readonly newBranchLabel: string = "New branch";
  public static readonly remotesLabel: string = "Remotes";
  public static readonly agentsLabel: string = "Agents";
  public static readonly agentIcon: IconName = "smart_toy";
  public static readonly agentsEmpty: string = "No agents work in this repository";
  public static readonly agentStateIcons: Readonly<Record<GitAgentState, IconName>> = {
    [GitAgentState.Working]: "progress_activity",
    [GitAgentState.WaitingForYou]: "pan_tool",
    [GitAgentState.Done]: "check_circle",
    [GitAgentState.Failed]: "error"
  };
  public static readonly agentStateLabels: Readonly<Record<GitAgentState, string>> = {
    [GitAgentState.Working]: "Working",
    [GitAgentState.WaitingForYou]: "Waiting for you",
    [GitAgentState.Done]: "Done",
    [GitAgentState.Failed]: "Failed"
  };
  public static readonly pullRequestsLabel: string = "Pull requests";
  public static readonly shownPullRequests: number = 20;
  public static readonly forkBranchMark: string = ":";
  public static readonly pullRequestsReading: string = "Reading pull requests…";
  public static readonly goToLine: string = "Go to line";
  public static readonly commentsTitle: string = "Comments";
  public static readonly noComments: string = "No comments yet.";
  public static readonly unfoldIcon: IconName = "unfold_more";
  public static readonly threadData: string = "thread";
  public static readonly replyLabel: string = "Reply to this thread";
  public static readonly replyPlaceholder: string = "Write a reply in Markdown";
  public static readonly replyAction: string = "Reply";
  public static readonly threadIcon: IconName = "forum";
  public static readonly resolveThread: string = "Resolve";
  public static readonly reactivateThread: string = "Reactivate";
  public static readonly autoCompleteResolveConfirm: string = "This is the last open thread of a pull request that completes by itself, so resolving it may merge it at once.";
  public static readonly resolveAnyway: string = "Resolve anyway";
  public static readonly cancelAction: string = "Cancel";
  public static readonly openThreadStates: readonly ThreadStatus[] = [ThreadStatus.Active, ThreadStatus.Pending];
  public static readonly doneThreadStates: readonly ThreadStatus[] = [ThreadStatus.Resolved, ThreadStatus.WontFix, ThreadStatus.ByDesign, ThreadStatus.Closed];
  public static readonly threadLabels: Readonly<Record<ThreadStatus, string>> = {
    [ThreadStatus.Active]: "Active",
    [ThreadStatus.Pending]: "Pending",
    [ThreadStatus.Resolved]: "Resolved",
    [ThreadStatus.WontFix]: "Won't fix",
    [ThreadStatus.ByDesign]: "By design",
    [ThreadStatus.Closed]: "Closed",
    [ThreadStatus.None]: ""
  };
  public static readonly pullRequestsEmpty: string = "No open pull requests";
  public static readonly pullRequestsSignIn: string = "Sign in to see pull requests";
  public static readonly tryAgainLabel: string = "Try again";
  public static readonly pullRequestsDraft: string = "Draft";
  public static readonly pullRequestsRunning: string = "checks running";
  public static readonly openSettingsCommand: string = "desktop.openSettings";
  public static readonly settingsPageArgument: string = "page";
  public static readonly newTerminalCommand: string = "terminal.new";
  public static readonly terminalFolderArgument: string = "folder";
  public static readonly tagsLabel: string = "Tags";
  public static readonly stashesLabel: string = "Stashes";
  public static readonly worktreesLabel: string = "Worktrees";
  public static readonly submodulesLabel: string = "Submodules";
  public static readonly folderIcon: IconName = "folder";
  public static readonly syncIcon: IconName = "sync";
  public static readonly changesIcon: IconName = "edit_note";
  public static readonly sectionOpenIcon: IconName = "keyboard_arrow_down";
  public static readonly sectionClosedIcon: IconName = "chevron_right";
  public static readonly remoteIcon: IconName = "cloud";
  public static readonly rowInsetRem: number = 0.5;
  public static readonly localTreeKey: string = "refs/heads/";
  public static readonly treeStepRem: number = 1.375;
  public static readonly worktreeIcon: IconName = "account_tree";
  public static readonly stashIcon: IconName = "inventory_2";
  public static readonly applyStashLabel: string = "Apply";
  public static readonly applyStashIcon: IconName = "content_paste";
  public static readonly popStashLabel: string = "Pop";
  public static readonly popStashIcon: IconName = "unarchive";
  public static readonly dropStashLabel: string = "Drop";
  public static readonly submoduleIcon: IconName = "folder_special";
  public static readonly repositoryLoading: string = "Reading the repository…";
  public static readonly switchingLabel: string = "Switching";
  public static readonly switchingIcon: IconName = "progress_activity";

  public static readonly suggestLabel: string = "Suggest";
  public static readonly suggestIcon: IconName = "stars_2";
  public static readonly amendLabel: string = "Amend the last commit";
  public static readonly amendCommitLabel: string = "Amend commit";
  public static readonly amendTitle: string = "Replace the last commit with its changes and the staged ones, under this message";
  public static readonly amendPushedTitle: string = "The last commit is already pushed, or there is none, so it can't be amended";
  public static readonly commitAndPushLabel: string = "Commit and push";

  public static formatOnBranch(branch: string): string {
    return `on ${branch}`;
  }

  public static readonly statusBarItemName: string = "git.branch";
  public static readonly statusBarBranchIcon: IconName = "call_split";
  public static readonly fetchedItemName: string = "git.fetched";
  public static readonly timeSettings: readonly string[] = ["desktop.timeFormat", "desktop.dateTimeFormat"];
  public static readonly commandItemName: string = "git.lastCommand";
  public static readonly commandLogViewName: string = "git.commands";
  public static readonly commandLogDefaultGroup: number = 0;
  public static readonly commandLogDefaultOrder: number = 20;
  public static readonly openCommandLogCommand: string = "git.openCommandLog";
  public static readonly openCommandLogTitle: string = "Open the command log";
  public static readonly commandLogIcon: IconName = "receipt_long";
  public static readonly openConflictsCommand: string = "git.openConflicts";
  public static readonly openConflictsTitle: string = "Open conflicts";
  public static readonly fetchCommand: string = "git.fetchChanges";
  public static readonly fetchTitle: string = "Git: Fetch";
  public static readonly pullCommand: string = "git.pullChanges";
  public static readonly pullTitle: string = "Git: Pull";
  public static readonly pushCommand: string = "git.pushChanges";
  public static readonly forcePushChangesCommand: string = "git.forcePushChanges";
  public static readonly forcePushFolderField: string = "folder";
  public static readonly forcePushBranchField: string = "branch";
  public static readonly forcePushUpstreamField: string = "upstream";
  public static readonly pushMovedMessage: string = "The branch, upstream or changes moved. Nothing was pushed. Check the Git view before pushing again.";
  public static readonly pushUnreadMessage: string = "The commit is made, but not pushed: the address it would go to couldn't be read. Push it from the Git view.";
  public static readonly forcePushHeadField: string = "head";
  public static readonly forcePushBasedOnField: string = "basedOn";
  public static readonly forcePushExpectedField: string = "expected";
  public static readonly forcePushDestinationField: string = "destination";
  public static readonly pushTitle: string = "Git: Push";
  public static readonly pushKey: string = "Mod+P";
  public static readonly stashCommand: string = "git.stashChanges";
  public static readonly stashTitle: string = "Git: Stash";
  public static readonly stashKey: string = "Mod+Shift+S";
  public static readonly stageAllCommand: string = "git.stageAll";
  public static readonly stageAllTitle: string = "Git: Stage all";
  public static readonly commitCommand: string = "git.commitChanges";
  public static readonly commitTitle: string = "Git: Commit";
  public static readonly newBranchCommand: string = "git.newBranch";
  public static readonly newBranchTitle: string = "Git: New branch";
  public static readonly newBranchKey: string = "Mod+Shift+N";
  public static readonly showDetailsLabel: string = "Show details";
  public static readonly detailsGone: string = "Details are no longer available.";
  public static readonly gitOutputLabel: string = "Git output";
  public static readonly showGitOutput: string = "Show Git output";
  public static readonly hideGitOutput: string = "Hide Git output";
  public static readonly commandLogFolderField: string = "folder";
  public static readonly commandLogCommandField: string = "commandId";
  public static readonly commandLogLabel: string = "Command log";
  public static readonly commandLogEndSlack: number = 1;
  public static readonly commandLogEmpty: string = "No git commands yet: each write you make here shows its command as it runs.";
  public static readonly commandDoneIcon: IconName = "check_circle";
  public static readonly commandFailedIcon: IconName = "error";
  public static readonly commandStoppedIcon: IconName = "do_not_disturb_on";
  public static readonly commandItemLength: number = 60;

  public static formatCommandLogWatchFailed(folder: string, reason: string): string {
    return `The command log of ${folder} doesn't follow new commands, since the folder couldn't be watched: ${reason}`;
  }

  public static formatCommandLogUnwatchFailed(folder: string, reason: string): string {
    return `The command log couldn't stop watching ${folder}: ${reason}`;
  }

  public static formatCommandLogTitle(folder: string): string {
    return `${Resources.commandLogLabel}: ${Resources.formatHistoryTitle(folder)}`;
  }

  public static formatCommandExit(exitCode: number | null): string {
    return Object.isNull(exitCode) ? "Didn't finish" : exitCode === 0 ? "Done" : `Exit code ${exitCode}`;
  }

  public static formatCommandDuration(milliseconds: number): string {
    return milliseconds < 1000 ? `${milliseconds} ms` : `${(milliseconds / 1000).toFixed(1)} s`;
  }

  public static formatCommandItem(line: string): string {
    return line.length > Resources.commandItemLength ? `${line.slice(0, Resources.commandItemLength - 1)}…` : line;
  }

  public static formatCommandItemTooltip(line: string, exitCode: number | null, milliseconds: number): string {
    return `${line}\n${Resources.formatCommandExit(exitCode)} in ${Resources.formatCommandDuration(milliseconds)}. Open the command log`;
  }

  public static formatFetched(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (minutes < 1)
      return "Fetched just now";
    if (hours < 1)
      return minutes === 1 ? "Fetched 1 minute ago" : `Fetched ${minutes} minutes ago`;
    if (days < 1)
      return hours === 1 ? "Fetched 1 hour ago" : `Fetched ${hours} hours ago`;
    return days === 1 ? "Fetched 1 day ago" : `Fetched ${days} days ago`;
  }

  public static formatFetchedTooltip(time: string): string {
    return `Last fetched ${time}`;
  }

  public static formatDetachedAt(shortId: string): string {
    return `Detached at ${shortId}`;
  }

  public static formatStatusBarTooltip(name: string, upstream: string | null, ahead: number, behind: number): string {
    const tracking = Object.isNull(upstream) ? "no upstream" : `${ahead} ahead of and ${behind} behind ${upstream}`;
    return `${name}, ${tracking}. Open the history`;
  }

  public static readonly aheadArrow: string = "↑";
  public static readonly behindArrow: string = "↓";

  public static formatAhead(ahead: number): string {
    return `${Resources.aheadArrow}${ahead}`;
  }

  public static formatAheadTitle(ahead: number): string {
    return `${ahead} ${ahead === 1 ? "commit" : "commits"} to push`;
  }

  public static formatBehindTitle(behind: number): string {
    return `${behind} ${behind === 1 ? "commit" : "commits"} to pull`;
  }

  public static formatRemoteAheadTitle(ahead: number): string {
    return `${ahead} ${ahead === 1 ? "commit" : "commits"} your branch doesn't have`;
  }

  public static formatRemoteBehindTitle(behind: number): string {
    return `${behind} ${behind === 1 ? "commit" : "commits"} on your branch it doesn't have`;
  }

  public static formatBehind(behind: number): string {
    return `${Resources.behindArrow}${behind}`;
  }

  public static formatHistoryTitle(folder: string): string {
    const name: string = folder.replace(/[\\/]+$/u, "").replace(/^.*[\\/]/u, "");
    return name.length === 0 ? Resources.historyTitleFallback : name;
  }

  public static formatHistoryTabTitle(folder: string): string {
    return `${Resources.viewTitle}: ${Resources.formatHistoryTitle(folder)}`;
  }

  public static formatHistoryTabTitleIn(folder: string, place: string): string {
    return `${Resources.formatHistoryTabTitle(folder)} (${place.length === 0 ? "/" : place})`;
  }

  public static formatHistoryTabsNotRenamed(reason: string): string {
    return `The open history tabs couldn't be renamed after one of them closed: ${reason}`;
  }

  public static formatHistoryTabsUnlabeled(reason: string): string {
    return `The restored history tabs couldn't be given Git's name and icon: ${reason}`;
  }

  public static formatParentFolder(folder: string): string {
    return folder.replace(/[\\/]+$/u, "").replace(/[\\/]+[^\\/]*$/u, "");
  }

  public static formatAgeMinutes(minutes: number): string {
    return `${minutes} min ago`;
  }

  public static formatAgeHours(hours: number): string {
    return `${hours} h ago`;
  }

  public static formatChangedFiles(count: number): string {
    return count === 1 ? "1 changed file" : `${count} changed files`;
  }

  public static readonly rootScansAtOnce: number = 4;
  public static readonly repositoryPickerIcon: IconName = "folder";
  public static readonly repositoryPickerLabel: string = "Choose the repository";
  public static readonly readingBranch: string = "Reading…";

  public static formatRootScanFailed(root: string, reason: string): string {
    return `Git couldn't look for repositories in ${root}: ${reason}`;
  }

  public static formatPickedRepository(name: string, hint: string | null, branch: string): string {
    return Object.isNull(hint) ? `Repository ${name}, on ${branch}. Choose another` : `Repository ${name} in ${hint}, on ${branch}. Choose another`;
  }

  public static readonly commitIdLength: number = 12;
  public static readonly copyIdLabel: string = "Copy commit id";
  public static readonly copyIcon: IconName = "content_copy";
  public static readonly moreActionsLabel: string = "More actions";
  public static readonly moreIcon: IconName = "more_horiz";
  public static readonly createBranchHereLabel: string = "Create branch here";
  public static readonly createTagHereLabel: string = "Create tag here";
  public static readonly branchMenuIcon: IconName = "call_split";
  public static readonly parentLabel: string = "Parent";
  public static readonly inLabel: string = "· In";

  public static formatShowParent(id: string): string {
    return `Show ${id} in the history`;
  }
  public static readonly noParent: string = "None: the first commit";
  public static readonly cherryPickLabel: string = "Cherry-pick";
  public static readonly cherryPickIcon: IconName = "copy_all";
  public static readonly revertLabel: string = "Revert";
  public static readonly predictedPathsShown: number = 3;
  public static readonly revertIcon: IconName = "undo";
  public static readonly branchHereLabel: string = "Branch here";
  public static readonly explainLabel: string = "Explain";
  public static readonly explainIcon: IconName = "stars_2";
  public static readonly fileLayoutLabel: string = "Show files as";
  public static readonly fileLayoutLabels: Readonly<Record<GitFileLayout, string>> = {
    [GitFileLayout.Tree]: "Tree",
    [GitFileLayout.Folders]: "Folders",
    [GitFileLayout.List]: "List"
  };
  public static readonly fileLayoutIcons: Readonly<Record<GitFileLayout, IconName>> = {
    [GitFileLayout.Tree]: "account_tree",
    [GitFileLayout.Folders]: "folder_open",
    [GitFileLayout.List]: "list"
  };
  public static readonly fileLayouts: readonly GitFileLayout[] = [GitFileLayout.Tree, GitFileLayout.Folders, GitFileLayout.List];
  public static readonly rowStartRem: number = 0.25;
  public static readonly filledRowStartRem: number = 0.5;
  public static readonly commitFileStepRem: number = 1.5;
  public static readonly groupFileStepRem: number = 1.375;
  public static readonly commitFilesLoading: string = "Reading the commit's files…";
  public static readonly commitFilesCut: string = "Git listed only part of this commit's files.";
  public static readonly removedSign: string = "−";
  public static readonly emptyTreeSha1: string = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  public static readonly emptyTreeSha256: string = "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321";
  public static readonly changeLetters: Readonly<Record<FileChange, string>> = {
    Added: "A", Modified: "M", Deleted: "D", Renamed: "R", Copied: "C", TypeChanged: "T", Conflict: "U"
  };
  public static readonly messageCut: string = " …";
  public static readonly branchHereTitle: string = "Make a branch at this commit without switching to it";
  public static readonly branchNameLabel: string = "New branch name";
  public static readonly createLabel: string = "Create";
  public static readonly cancelLabel: string = "Cancel";
  public static readonly tagHereLabel: string = "Tag";
  public static readonly tagHereTitle: string = "Make a tag at this commit";
  public static readonly tagNameLabel: string = "New tag name";
  public static readonly switchLabel: string = "Switch to branch";

  public static formatRemoteBranch(remote: string, branch: string): string {
    return `${remote}/${branch}`;
  }
  public static formatSwitchToBranch(name: string): string {
    return `${Resources.switchLabel} ${name}`;
  }
  public static readonly switchIcon: IconName = "swap_horiz";
  public static readonly openInBrowserLabel: string = "Open in browser";
  public static readonly copyLinkLabel: string = "Copy link";
  public static readonly copyLinkIcon: IconName = "link";
  public static readonly renameLabel: string = "Rename…";
  public static readonly renameIcon: IconName = "edit";
  public static readonly deleteLabel: string = "Delete";
  public static readonly deleteIcon: IconName = "delete";
  public static readonly cherryPickTitle: string = "Apply this commit's change onto the current branch as a new commit";
  public static readonly revertTitle: string = "Make a new commit on the current branch that undoes this commit's change";

  public static formatFilesChanged(count: number): string {
    return count === 1 ? "1 file changed" : `${count} files changed`;
  }

  public static formatSimilarity(letter: string, similarity: number): string {
    return `${letter} ${similarity}%`;
  }

  public static formatMovedFrom(path: string): string {
    return ` from ${path}`;
  }

  public static readonly peopleSeparator: string = " · ";
  public static readonly signatureIcons: Readonly<Record<SignatureState, IconName>> = { Verified: "verified", Unverified: "gpp_maybe", None: "remove_moderator" };

  public static formatSignature(state: SignatureState, signer: string | null): string {
    const by: string = Object.isNull(signer) ? "" : ` by ${signer}`;
    return state === SignatureState.Verified ? `Signed${by}, verified against the keys you trust` : `Signed${by}, but the signature isn't verified`;
  }

  public static readonly commitPullRequestIcon: IconName = "alt_route";
  public static readonly commitCommentsIcon: IconName = "forum";

  public static formatCommitComments(count: number, isCapped: boolean): string {
    const shown: string = `${count}${isCapped ? "+" : ""}`;
    return count === 1 && !isCapped ? "1 review comment on this commit" : `${shown} review comments on this commit`;
  }
  public static readonly commitPullRequestStates: Readonly<Record<GitPullRequestState, string>> = {
    [GitPullRequestState.Open]: "Open",
    [GitPullRequestState.Draft]: "Draft",
    [GitPullRequestState.Merged]: "Merged",
    [GitPullRequestState.Closed]: "Closed"
  };

  public static formatCommitPullRequestNote(approvals: number, passed: number, failing: number, pending: number): string {
    const total: number = passed + failing + pending;
    const parts: string[] = approvals === 0 ? [] : [approvals === 1 ? "1 approval" : `${approvals} approvals`];
    if (failing > 0)
      parts.push(`${failing} of ${total} checks failed`);
    else if (pending > 0)
      parts.push(`${pending} of ${total} checks running`);
    else if (passed > 0)
      parts.push(`${passed} of ${total} checks passed`);
    return parts.join(Resources.peopleSeparator);
  }

  public static formatCommitted(committer: string, date: string): string {
    return `committed by ${committer} ${date}`;
  }

  public static formatAuthored(date: string): string {
    return `authored ${date}`;
  }

  public static formatCommitLabel(shortId: string): string {
    return `Commit ${shortId}`;
  }

  public static readonly conflictsDocumentName: string = "git.conflicts";
  public static readonly conflictsTitle: string = "Conflicts";
  public static readonly conflictFilesLabel: string = "Files in the operation";
  public static readonly conflictIcon: IconName = "warning";
  public static readonly resolvedTitle: string = "Resolved";
  public static readonly resolvedIcon: IconName = "check_circle";
  public static readonly mergedCleanlyTitle: string = "Merged cleanly";
  public static readonly cleanFileIcon: IconName = "description";
  public static readonly commitDetailLabel: string = "Commit";
  public static readonly commitDetailViewName: string = "git.commitView";
  public static readonly commitDetailIcon: IconName = "commit";
  public static readonly commitDetailDefaultGroup: number = 0;
  public static readonly commitDetailDefaultOrder: number = 45;
  public static readonly commitDocumentName: string = "git.commitDocument";
  public static formatCommitDocumentTitle(folder: string, id: string | null): string {
    const commit: string = Object.isNull(id) ? Resources.commitDetailLabel : Resources.formatCommitLabel(id.slice(0, Resources.shortIdLength));
    return `${commit}: ${Resources.formatHistoryTitle(folder)}`;
  }
  public static readonly commitDetailEmpty: string = "Choose a commit to see its details";
  public static readonly conflictDetailLabel: string = "Conflict";
  public static readonly conflictDetailViewName: string = "git.conflictDetail";
  public static readonly conflictDetailViewInstance: string = "selected";
  public static readonly conflictDetailDefaultGroup: number = 0;
  public static readonly conflictDetailDefaultOrder: number = 50;
  public static readonly conflictDetailEmpty: string = "Open the conflicts of a merge or rebase to see the conflict here.";
  public static readonly rebasePreviewLabel: string = "Rebase preview";
  public static readonly rebasePreviewViewName: string = "git.rebasePreview";
  public static readonly rebasePreviewViewInstance: string = "selected";
  public static readonly rebasePreviewIcon: IconName = "low_priority";
  public static readonly rebasePreviewDefaultGroup: number = 0;
  public static readonly rebasePreviewDefaultOrder: number = 60;
  public static readonly rebasePreviewEmpty: string = "Open an interactive rebase to preview it.";
  public static readonly workspaceAcrossDocumentName: string = "git.workspaceAcross";
  public static readonly workspaceAcrossInstance: string = "selected";
  public static readonly workspaceAcrossIcon: IconName = "hub";
  public static readonly openAcrossCommand: string = "git.openAcross";
  public static readonly workspaceAcrossEmpty: string = "Open a workspace to see its repositories together here.";
  public static readonly beforeCommitTitle: string = "Before you commit";
  public static readonly baseTitle: string = "Base";
  public static readonly noBaseNote: string = "No base: both sides added this text.";
  public static readonly noMarkersLeft: string = "No conflict markers left in resolved files";
  public static readonly rerereNote: string = "Resolutions are remembered (rerere), so the same conflict resolves itself the next time it comes up.";
  public static readonly shownCleanFiles: number = 2;
  public static readonly oursLabel: string = "Ours";
  public static readonly theirsLabel: string = "Theirs";
  public static readonly takeOursLabel: string = "Take all ours";
  public static readonly takeTheirsLabel: string = "Take all theirs";
  public static readonly deleteFileLabel: string = "Delete the file";
  public static readonly resultLabel: string = "Result";
  public static readonly resultIcon: IconName = "edit";
  public static readonly showBaseLabel: string = "Show base";
  public static readonly baseIcon: IconName = "history";
  public static readonly baseNote: string = "where both sides started";
  public static readonly previousConflictLabel: string = "Previous";
  public static readonly previousConflictIcon: IconName = "arrow_upward";
  public static readonly nextConflictLabel: string = "Next conflict";
  public static readonly nextConflictIcon: IconName = "arrow_downward";
  public static readonly markResolvedLabel: string = "Mark resolved";
  public static readonly deletedOnThisSide: string = "This side deleted the file.";
  public static readonly reusedNote: string = "Git reused a recorded resolution of this conflict. Check it before you keep it.";
  public static readonly editedNote: string = "This is the file as it is on disk now. Take all ours and Take all theirs replace all of it, including any changes you made.";
  // The lines the runtime takes for conflict markers, one of which keeps a file from being marked resolved.
  public static readonly conflictMarkerPattern: RegExp = /^(?:<{7}|\|{7}|>{7})(?: |$)|^={7}$/mu;
  public static readonly binaryNote: string = "This file can't be shown as text. Choose one side's whole file.";
  public static readonly noOperation: string = "No merge, rebase, cherry-pick or revert is in progress, and no file is in conflict.";
  public static readonly otherFolderNote: string = "Open this folder in the Git panel to resolve its conflicts.";
  public static readonly abortOperationIcon: IconName = "close";
  public static readonly continueOperationIcon: IconName = "check";
  public static readonly skipOperationIcon: IconName = "skip_next";

  public static readonly abortLabels: Readonly<Record<OperationKind, string>> = {
    Merge: "Abort merge", Rebase: "Abort rebase", CherryPick: "Abort cherry-pick", Revert: "Abort revert"
  };

  public static readonly skipLabels: Readonly<Record<OperationKind, string | null>> = {
    Merge: null, Rebase: "Skip this commit", CherryPick: "Skip this commit", Revert: "Skip this commit"
  };

  public static readonly operationNouns: Readonly<Record<OperationKind, string>> = {
    Merge: "merge", Rebase: "rebase step", CherryPick: "cherry-pick", Revert: "revert"
  };

  public static readonly commitOperationLabels: Readonly<Record<OperationKind, string>> = {
    Merge: "Commit the merge", Rebase: "Commit the rebase step", CherryPick: "Commit the cherry-pick", Revert: "Commit the revert"
  };

  // Why Commit is off for an operation resolved to the branch's own content, and what ends it instead; a merge is committed as it is.
  public static readonly emptiedHints: Readonly<Record<OperationKind, string | null>> = {
    Merge: null, Rebase: "Nothing is staged to commit. Continue the rebase instead.",
    CherryPick: "Nothing is staged to commit. Skip this commit, or stage a change.", Revert: "Nothing is staged to commit. Skip this commit, or stage a change."
  };

  public static readonly allResolvedText: string = "Every conflict is resolved.";
  public static readonly emptiedOperationText: string = "Nothing is in conflict, and nothing is left to commit. Skip this commit, or stage a change.";

  public static readonly continueLabels: Readonly<Record<OperationKind, string>> = {
    Merge: "Commit the merge", Rebase: "Continue the rebase", CherryPick: "Commit the cherry-pick", Revert: "Commit the revert"
  };

  public static readonly resolutionNotes: Readonly<Record<GitResolvedBy, string>> = { Ours: "ours", Theirs: "theirs", Both: "both", Edited: "edited", Deleted: "deleted" };

  public static formatConflictTitle(conflict: number, conflicts: number): string {
    return `Conflict ${conflict} of ${conflicts}`;
  }

  public static formatConflictLines(first: number, last: number): string {
    return first === last ? `line ${first}` : `lines ${first} to ${last}`;
  }

  public static formatMarkersLeft(paths: readonly string[]): string {
    const names: string = paths.length === 1 ? paths.join("") : `${paths.slice(0, -1).join(", ")} and ${paths.slice(-1).join("")}`;
    return `Conflict markers left in ${names}`;
  }

  public static formatMarkerCheckFailed(message: string): string {
    return `The check for conflict markers failed: ${message}`;
  }

  public static formatConflictProgress(resolved: number, conflicts: number): string {
    return `${resolved} of ${conflicts}`;
  }

  public static formatSideCommit(label: string, commit: string | null): string | null {
    const shortId = commit?.slice(0, Resources.shortIdLength) ?? label;
    return label.endsWith(shortId) ? null : ` · ${shortId}`;
  }

  public static formatMarkerLeft(line: number): string {
    return `Line ${line} is still a conflict marker: remove it to mark the file resolved`;
  }

  public static formatResultNote(resolved: readonly boolean[]): string {
    return ["editable", ...(resolved.length === 0 ? [] : [resolved.map((t, i) => `conflict ${i + 1} ${t ? "resolved" : "open"}`).join(", ")])].join(" · ");
  }

  public static formatMoreCleanFiles(count: number): string {
    return `${count} more`;
  }

  public static formatResolvedCount(resolved: number, files: number): string {
    return `${resolved} of ${files} ${files === 1 ? "file" : "files"} resolved`;
  }

  public static formatMorePaths(count: number): string {
    return `+${count} more`;
  }

  public static formatPrediction(action: string, prediction: GitPrediction | null): string | null {
    switch (prediction?.outcome) {
      case PredictionOutcome.UpToDate:
        return `${action}: already on this branch.`;
      case PredictionOutcome.FastForward:
      case PredictionOutcome.Clean:
        return `${action} applies cleanly.`;
      case PredictionOutcome.Conflicts:
        return `${action} would conflict in ${Resources.formatCount(prediction.paths.length)} ${prediction.paths.length === 1 ? "file" : "files"}`;
      default:
        return null;
    }
  }

  public static formatConflictsTitle(folder: string): string {
    return `${Resources.conflictsTitle}: ${Resources.formatHistoryTitle(folder)}`;
  }

  public static readonly diffDocumentName: string = "git.diffDocument";
  public static readonly diffPictureMilliseconds: number = 250;
  public static readonly diffPlacesKept: number = 50;
  public static readonly firstMarkFactor: number = 0x01000193;
  public static readonly secondMarkFactor: number = 0x5bd1e995;
  public static readonly componentStylePattern: RegExp = /_ng(?:host|content)-([\w-]+)/u;
  public static readonly diffFolderField: string = "folder";
  public static readonly diffPathField: string = "path";
  public static readonly diffStagedField: string = "staged";
  public static readonly carriageReturnLineFeed: string = "\r\n";
  public static readonly lineFeed: string = "\n";
  public static readonly lineBreakPattern: RegExp = /\r\n|\r|\n/gu;
  public static readonly indexLabel: string = "Index";
  public static readonly workingTreeLabel: string = "Working Tree";
  public static readonly previousChangeLabel: string = "Previous change";
  public static readonly previousChangeIcon: IconName = "arrow_upward";
  public static readonly nextChangeLabel: string = "Next change";
  public static readonly nextChangeIcon: IconName = "arrow_downward";
  public static readonly previousChangeKey: string = "alt+up";
  public static readonly nextChangeKey: string = "alt+down";
  public static readonly primaryModifier: string = "ctrl";
  public static readonly stagedSideLabel: string = "Staged";
  public static readonly workingTreeSideLabel: string = "Working tree";
  public static readonly stageFileLabel: string = "Stage all changes in this file";
  public static readonly unstageFileLabel: string = "Unstage all changes in this file";
  public static readonly discardFileLabel: string = "Discard all changes in this file…";
  public static readonly openFileLabel: string = "Open file";
  public static readonly showWhitespaceChangesLabel: string = "Show whitespace changes";
  public static readonly filePathLabel: string = "File path";
  public static readonly openFileIcon: IconName = "open_in_new";
  public static readonly binaryDiffNote: string = "This file is binary or too large to compare.";
  public static readonly dropEditsTitle: string = "Discard unsaved edits?";
  public static readonly dropEditsLabel: string = "Discard edits";
  public static readonly fileChangedNote: string = "This file changed on disk. Reload shows it as it is now and drops your edits.";
  public static readonly reloadLabel: string = "Reload";
  public static readonly lineEndChanges: Readonly<Record<LineEndChange, string>> = {
    [LineEndChange.ToCrLf]: "the line endings changed, from LF to CRLF",
    [LineEndChange.ToLf]: "the line endings changed, from CRLF to LF",
    [LineEndChange.Mixed]: "the line endings changed, some to CRLF and others to LF"
  };
  public static readonly markAddedNote: string = "a byte order mark was added";
  public static readonly markRemovedNote: string = "the byte order mark was removed";
  public static readonly executableAddedNote: string = "the executable bit was added";
  public static readonly executableRemovedNote: string = "the executable bit was removed";
  private static readonly formatKindTexts: Readonly<Record<GitFormatKind, string>> = {
    [GitFormatKind.LineEnds]: "line endings",
    [GitFormatKind.ByteOrderMark]: "byte order mark",
    [GitFormatKind.Executable]: "executable bit"
  };
  private static readonly formatKindPluralTexts: Readonly<Record<GitFormatKind, string>> = {
    [GitFormatKind.LineEnds]: "line endings",
    [GitFormatKind.ByteOrderMark]: "byte order marks",
    [GitFormatKind.Executable]: "executable bits"
  };
  private static readonly formatKindNames: Intl.ListFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });
  private static readonly formatKindAlternatives: Intl.ListFormat = new Intl.ListFormat("en-GB", { type: "disjunction" });
  public static readonly wordsSeparator: string = ", ";
  // From how many files on the list says once that no line's text changed in them.
  public static readonly formatFilesNoted: number = 5;
  public static readonly restoreLabel: string = "Restore";
  public static readonly recountFailedMessage: string = "The files changed meanwhile and their lines couldn't be counted again, so nothing was restored.";
  public static readonly fileChangedElsewhereNote: string =
    "The file changed on disk, so your edits weren't saved and nothing was staged. Copy your edits if you need them, then reload the file.";
  public static readonly stageChangeAction: string = "stage";
  public static readonly stageChangeLabel: string = "Stage this change";
  public static readonly unstageChangeAction: string = "unstage";
  public static readonly unstageChangeLabel: string = "Unstage this change";
  public static readonly revertChangeAction: string = "revert";
  public static readonly revertChangeLabel: string = "Revert this change";

  public static formatDiffTitle(path: string, staged: boolean): string {
    return `${path.slice(path.lastIndexOf(Resources.slash) + 1)} (${staged ? Resources.indexLabel : Resources.workingTreeLabel})`;
  }

  public static formatKeyTip(label: string, keys: string): string {
    return `${label} (${keys})`;
  }

  public static formatChangeCount(count: number): string {
    return count === 1 ? "1 change" : `${count} changes`;
  }

  public static formatChangeNote(position: number, count: number): string {
    return `Change ${position} of ${count}`;
  }

  public static readonly recentActionsLabel: string = "Recent actions";
  public static readonly recentActionsIcon: IconName = "manage_history";
  public static readonly noRecentActions: string = "No actions yet";
  public static readonly forcePushOfferLabel: string = "Force push\u2026";
  public static readonly forcePushTitle: string = "Force push with lease?";
  public static readonly forcePushLabel: string = "Force push";
  public static readonly switchMergeTitle: string = "Switch and merge?";
  public static readonly switchMergeLabel: string = "Switch and merge";
  public static readonly dropMovedMessage: string =
    "Nothing was merged, because the repository changed after you dropped the branch. Look at the history and try again.";
  public static readonly recentActionNames: Readonly<Record<string, string>> = {
    "git.stage": "Stage", "git.unstage": "Unstage", "git.discard": "Discard", "git.createBranch": "Create a branch", "git.switchBranch": "Switch branch",
    "git.commit": "Commit", "git.amend": "Amend the last commit", "git.push": "Push", "git.pull": "Pull", "git.cherryPick": "Cherry-pick", "git.revert": "Revert",
    "git.createBranchAt": "Create a branch at a commit", "git.renameBranch": "Rename a branch", "git.deleteBranch": "Delete a branch", "git.createTag": "Tag",
    "git.deleteTag": "Delete a tag", "git.stageLines": "Stage lines", "git.unstageLines": "Unstage lines",
    "git.stageChange": "Stage a change", "git.unstageChange": "Unstage a change", "git.undo": "Undo", "git.reset": "Reset",
    "git.undoCommit": "Undo the last commit", "git.forcePush": "Force push", "git.resolveConflict": "Resolve a conflict", "git.continueOperation": "Continue",
    "git.abortOperation": "Abort", "git.skipOperation": "Skip a commit", "git.merge": "Merge", "git.stash": "Stash",
    "git.stashApply": "Apply a stash", "git.stashPop": "Pop a stash", "git.stashDrop": "Drop a stash", "git.fetch": "Fetch", "git.rebase": "Rebase"
  };

  public static readonly fetchOfferLabel: string = "Fetch";
  public static readonly fetchFolderField: string = "folder";

  public static formatRepositoryAction(action: string, folder: string): string {
    return `${action}: ${Resources.formatHistoryTitle(folder)}`;
  }

  public static formatShowRepositoryFirst(verb: string, folder: string): string {
    return `Show ${Resources.formatHistoryTitle(folder)} in the Git view to ${verb} it.`;
  }

  // What runs, named by its repository's name when the view shows another one.
  public static formatRunningIn(folder: string | null, text: string): string {
    return Object.isNull(folder) ? text : `${Resources.formatHistoryTitle(folder)}: ${text}`;
  }

  public static formatWriteRunning(running: string): string {
    return `Git is still running ${running}. Try again once it ends.`;
  }

  public static formatRepositoryBusy(verb: string, folder: string): string {
    return `Git is busy in ${Resources.formatHistoryTitle(folder)}. Try to ${verb} it again once that ends.`;
  }

  public static formatRepositoryUnread(verb: string, folder: string): string {
    return `Git couldn't read ${Resources.formatHistoryTitle(folder)}, so it can't ${verb} it. The Git view says why.`;
  }

  public static formatDiscardInexact(path: string): string {
    return `Nothing was discarded: ${path} stands for a file name that isn't UTF-8, so Git can't bring that file back, and another file can be shown the same. Rename the file first.`;
  }

  public static formatMoveInexact(path: string, staged: boolean): string {
    return staged
      ? `Nothing was unstaged: ${path} stands for a file name that isn't UTF-8, so this diff can't tell which file it shows. Unstage it from its row in Staged instead.`
      : `Nothing was staged: ${path} stands for a file name that isn't UTF-8, so this diff can't tell which file it shows. Stage it from its row in Changes instead.`;
  }

  public static formatAskLeft(folder: string): string {
    return `Nothing changed, since the Git view shows another repository now. Show ${Resources.formatHistoryTitle(folder)} in the Git view and try again.`;
  }

  public static formatPushLeft(folder: string): string {
    return `The commit is made, but not pushed yet. ${Resources.formatShowRepositoryFirst(Resources.pushVerb, folder)}`;
  }

  public static readonly pushVerb: string = "push";
  public static readonly fetchVerb: string = "fetch";
  public static readonly forcePushVerb: string = "force push";
  public static formatForcePushText(branch: string, upstream: string, shortId: string): string {
    return `This replaces the commits ${upstream} has that ${branch} doesn't with ${branch}'s, only while ${upstream} still points at ${shortId}, `
      + `as the last fetch saw it. If anyone pushed since, the remote refuses it and nothing changes.`;
  }

  public static formatRecentAction(method: string, branch: string | null): string {
    const name: string = Resources.recentActionNames[method] ?? method;
    return Object.isNull(branch) ? name : `${name} on ${branch}`;
  }

  public static readonly rebaseDocumentName: string = "git.interactiveRebase";
  public static readonly squashPrefix: string = "squash! ";
  public static readonly messageLineEnd: string = "\n";
  public static readonly headLabel: string = "HEAD";
  public static readonly rebaseNoTarget: string = "Open a commit's detail and choose Rebase onto here to start a rebase.";
  public static readonly dragType: string = "text/plain";
  public static readonly blankDragImage: string = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  public static readonly checkingIcon: IconName = "progress_activity";
  public static readonly okTone: string = "ok";
  public static readonly warningTone: string = "warning";
  public static readonly mutedTone: string = "muted";
  public static readonly warningIcon: IconName = "warning";
  public static readonly rebaseTitle: string = "Rebase";
  public static readonly rebaseIcon: IconName = "low_priority";
  public static readonly dropRebaseIcon: IconName = "low_priority";
  public static readonly dropRequestIcon: IconName = "alt_route";
  public static readonly dropCleanIcon: IconName = "check_circle";
  public static readonly dropCheckingIcon: IconName = "progress_activity";
  public static readonly dropChecking: string = "Checking for conflicts…";
  public static readonly dropClean: string = "No conflicts predicted";
  public static readonly dropUpToDate: string = "Already merged";

  public static formatDropTitle(source: string, target: string): string {
    return `Drop ${source} on ${target}`;
  }

  public static formatDropConflicts(paths: readonly string[]): string {
    return `Conflicts predicted in ${Resources.formatCount(paths.length)} ${paths.length === 1 ? "file" : "files"}: ${paths.slice(0, Resources.predictedPathsShown).join(", ")}${
      paths.length > Resources.predictedPathsShown ? ` and ${Resources.formatCount(paths.length - Resources.predictedPathsShown)} more` : ""}`;
  }

  public static formatDropChecked(canMerge: boolean, source: string, target: string): string {
    return `Checked against ${canMerge ? target : source} without touching your files.`;
  }

  public static readonly dropSameCommit: string = "Both point at the same commit.";

  public static formatDropUnpredicted(source: string, target: string): string {
    return `Switch to ${source} or ${target} to see what a merge of the two would do.`;
  }

  public static formatDropMerge(source: string, target: string): string {
    return `Merge ${source} into ${target}`;
  }

  public static formatDropMergeNeedsSwitch(target: string): string {
    return `Switch to ${target} to merge into it`;
  }

  public static formatDropSwitchMerge(source: string, target: string): string {
    return `Switch to ${target} and merge ${source}`;
  }

  public static formatSwitchMergeText(source: string, target: string): string {
    return `Git first switches to ${target}, then merges ${source} into it. You stay on ${target} afterwards.`;
  }

  public static formatSwitchMergeMoved(target: string): string {
    return `Git switched to ${target} but merged nothing, because ${target} changed meanwhile. Look at the history and try again.`;
  }

  public static formatSwitchMergeRepositoryChanged(target: string): string {
    return `Git switched to ${target} but merged nothing, because the repository changed meanwhile. Look at the history and try again.`;
  }

  public static formatSwitchMergeFilesChanged(target: string): string {
    return `Git switched to ${target} but merged nothing, because files changed meanwhile. Commit or stash your changes and try again.`;
  }

  public static formatSwitchMergeChanges(target: string): string {
    return `Commit or stash your changes first: switching to ${target} to merge would carry them along.`;
  }

  public static formatDropRebase(source: string, target: string): string {
    return `Rebase ${source} onto ${target}`;
  }

  public static formatDropRebaseNeedsSwitch(source: string): string {
    return `Switch to ${source} to rebase it`;
  }

  public static formatDropRequest(target: string): string {
    return `Open a pull request into ${target}`;
  }

  public static formatDropRequestNeedsHost(source: string, target: string): string {
    return `Push ${source} to a remote whose host opens pull requests to open one into ${target}`;
  }

  public static readonly mergeLabel: string = "Merge";
  public static readonly mergeTitle: string = "Merge this branch into the current branch";
  public static readonly rebaseHereLabel: string = "Rebase onto here";
  public static readonly rebaseHereTitle: string = "Rebase the current branch onto this commit, choosing what happens to each of its commits.";
  public static readonly rebaseScreenLabel: string = "Interactive rebase";
  public static readonly rebaseHint: string = "Drag a row or press Alt+↑ and Alt+↓ to reorder. P, R, E, S, F and D set a row's action. Each row is checked against the commits before it, so you see a conflict before you start.";
  public static readonly tidyUpLabel: string = "Tidy up for review";
  public static readonly tidyUpIcon: IconName = "stars_2";
  public static readonly actionColumn: string = "Action";
  public static readonly commitColumn: string = "Commit";
  public static readonly messageColumn: string = "Message";
  public static readonly checkColumn: string = "Check";
  public static readonly dragIcon: IconName = "drag_indicator";
  public static readonly rebaseActionTitles: Readonly<Record<RebaseAction, string>> = {
    Pick: "Pick", Reword: "Reword", Edit: "Edit", Squash: "Squash", Fixup: "Fixup", Drop: "Drop"
  };
  public static readonly rebaseActionKeys: Readonly<Record<string, RebaseAction>> = {
    p: "Pick", r: "Reword", e: "Edit", s: "Squash", f: "Fixup", d: "Drop"
  };
  public static readonly rebaseMessageLabel: string = "New message";
  public static readonly checkingLabel: string = "Checking…";
  public static readonly appliesCleanly: string = "Applies cleanly";
  public static readonly leftOut: string = "Left out";
  public static readonly notChecked: string = "Not checked on this git";
  public static readonly droppedClean: string = "clean";
  public static readonly droppedRefused: string = "nothing before it to fold into";
  public static readonly advicePlaces: number = 20;
  public static readonly checkIcons: Readonly<Record<RebaseCheckOutcome, IconName>> = {
    Clean: "check_circle", Conflicts: "warning", Folded: "merge_type", Dropped: "do_not_disturb_on", Unavailable: "help"
  };
  public static readonly moveStackedLabel: string = "Move stacked branches with it";
  public static readonly foldFixupsLabel: string = "Fold fixup! commits into their targets";
  public static readonly undoBackLabel: string = "Undo puts the branch back as it was, once the rebase finishes";
  public static readonly undoBackTitle: string =
    "Always on: a finished rebase is in the Undo menu, which puts the branch and the stacked branches it moved back where they were. A rebase that stops on a conflict goes back with Abort rebase.";
  public static readonly runTestsLabel: string = "Run the tests after each commit";
  public static readonly runTestsNote: string = "stops at the first commit that fails";
  public static readonly startRebaseLabel: string = "Start rebase";
  public static readonly startIcon: IconName = "play_arrow";
  public static readonly nowLabel: string = "Now";
  public static readonly afterLabel: string = "After";
  public static readonly movedTooLabel: string = "moved too";
  public static readonly showConflictLabel: string = "Show the conflict now";
  public static readonly showConflictWaits: string = "Opens the conflict once the rebase stops on it";
  public static readonly foldFirstRefusal: string = "The first kept commit can't be squashed or fixed up, since there's nothing before it to fold into.";
  public static readonly pushedNote: string = "The branch has been pushed. After the rebase, Push will offer a force push with lease, which refuses if someone else pushed meanwhile.";
  public static readonly emptyRebase: string = "The branch has no commits past this one to rebase.";

  public static formatRebaseHeading(count: number, branch: string | null, onto: string): string {
    return `Rebase ${Resources.formatCount(count)} ${count === 1 ? "commit" : "commits"} of ${branch ?? "the detached HEAD"} onto ${onto}`;
  }

  public static formatRebaseDocumentTitle(folder: string): string {
    return `${Resources.rebaseTitle}: ${Resources.formatHistoryTitle(folder)}`;
  }

  public static formatFoldsInto(id: string): string {
    return `Folds into ${id}`;
  }

  public static formatConflictsIn(paths: readonly string[]): string {
    return `Conflicts in ${paths.join(", ")}`;
  }

  public static formatStackedFollow(names: readonly string[]): string {
    return `${names.join(", ")} ${names.length === 1 ? "follows" : "follow"}`;
  }

  public static formatDroppedHere(check: string): string {
    return `Dropped here: ${check.charAt(0).toLowerCase()}${check.slice(1)}`;
  }

  public static formatDropAdvice(id: string, above: string | null, paths: readonly string[]): string {
    return `dropping ${id} ${Object.isNull(above) ? "to the top" : `below ${above}`} clears the conflict in ${paths.join(", ")}`;
  }

  public static formatTheFold(action: string): string {
    return `the ${action.toLowerCase()}`;
  }

  public static formatWithAdvice(summary: string, advice: string): string {
    return `${summary} · ${advice}`;
  }

  public static formatCommitsBecome(before: number, after: number): string {
    return `${before} ${before === 1 ? "commit becomes" : "commits become"} ${after}`;
  }

  public static formatCommitsFrom(count: number, base: string): string {
    return `${count} ${count === 1 ? "commit" : "commits"} from ${base}`;
  }

  public static formatAheadOfBase(count: number): string {
    return `${count} ${count === 1 ? "commit" : "commits"} ahead of the base`;
  }

  public static formatStepStops(step: number): string {
    return `Step ${step} will stop on a conflict`;
  }

  public static formatStepStopsNote(paths: readonly string[], onto: string, commit: string): string {
    return `${paths.join(", ")} changed on ${onto}. The same lines change in ${commit}. You can resolve it when the rebase stops, or move or drop this commit.`;
  }

  public static formatSquashMessage(leader: string, folded: string): string {
    return `${leader}\n\n${folded}`;
  }

  public static readonly workspaceDocumentName: string = "git.workspace";
  public static readonly openWorkspaceCommand: string = "git.openWorkspace";
  public static readonly openRepositoriesInstance: string = "open";
  public static readonly dashboardTitle: string = "Dashboard";
  public static readonly openDashboardTitle: string = "Open dashboard";
  public static readonly dashboardIcon: IconName = "dashboard";
  public static readonly workspaceIcon: IconName = "workspaces";
  public static readonly addIcon: IconName = "add";
  public static readonly fetchAllIcon: IconName = "download";
  public static readonly moveUpIcon: IconName = "arrow_upward";
  public static readonly moveDownIcon: IconName = "arrow_downward";
  public static readonly removeIcon: IconName = "close";
  public static readonly filterIcon: IconName = "filter_list";
  public static readonly workspacesHeading: string = "Workspaces";
  public static readonly newWorkspaceTitle: string = "New workspace";
  public static readonly renameWorkspaceTitle: string = "Rename workspace";
  public static readonly removeWorkspaceTitle: string = "Remove workspace";
  public static readonly workspaceNameLabel: string = "Workspace name";
  public static readonly fetchAllTitle: string = "Fetch all";
  public static readonly addMenuTitle: string = "Add repository";
  public static readonly addLocalTitle: string = "Add a local repository…";
  public static readonly cloneRepositoryTitle: string = "Clone a repository…";
  public static readonly initRepositoryTitle: string = "Initialize a repository…";
  public static readonly cloneIcon: IconName = "download";
  public static readonly initIcon: IconName = "create_new_folder";
  public static readonly cloneCommand: string = "git.cloneRepository";
  public static readonly cloneCommandTitle: string = "Git: Clone repository…";
  public static readonly initCommand: string = "git.initRepository";
  public static readonly initCommandTitle: string = "Git: Initialize repository…";
  public static readonly cloneTitle: string = "Clone a repository";
  public static readonly cloneSourceLabel: string = "Clone source";
  public static readonly cloneUrlSource: string = "url";
  public static readonly cloneUrlTitle: string = "URL";
  public static readonly cloneSourceSeparator: string = " ";
  public static readonly hostIdSeparator: string = ".";
  public static readonly cloneUrlLabel: string = "Repository URL";
  public static readonly cloneUrlHint: string = "An https or ssh address, such as https://github.com/team/repository.git.";
  public static readonly cloneListReading: string = "Reading the repositories…";
  public static readonly cloneListSignedOut: string = "Sign in to this account again to list its repositories.";
  public static readonly cloneListEmpty: string = "This account has no repositories.";
  public static readonly cloneListNoMatches: string = "No repository matches.";
  public static readonly cloneListFailed: string = "The repositories couldn't be read.";
  public static readonly cloneListSearching: string = "Searching all of the account's repositories…";
  public static readonly cloneSearchNoMatchesMore: string = "No repository among the ones searched matches; to clone another, enter its URL.";
  public static readonly cloneSearchDelayMilliseconds: number = 400;
  public static readonly openingDiffHoldMilliseconds: number = 1_000;
  public static readonly checkPollInterval: number = 20_000;
  public static readonly backgroundCheckPollInterval: number = 60_000;
  public static readonly steadyRefreshInterval: number = 180_000;
  public static readonly refreshRepositoriesLabel: string = "Refresh the list";
  public static readonly refreshIcon: IconName = "refresh";
  public static readonly forkLabel: string = "Fork";
  public static readonly privateLabel: string = "Private";
  public static readonly clonePathLabel: string = "Local path";
  public static readonly clonePathPlaceholder: string = "Choose a folder, or type a full path";
  public static readonly clonePathNotFull: string = "Enter a full path, such as /home/kim/site or C:\\Projects\\site.";
  public static readonly clonePathFullPattern: RegExp = /^(?:[a-z]:)?[\\/]/iu;
  public static readonly clonePathEndPattern: RegExp = /(?<=.)[\\/]+$/u;
  public static readonly chooseLabel: string = "Choose…";
  public static readonly cloneNameRefused: string = "A folder name can't start or end with a space, hold / \\ : * ? \" < > |, or be . or ..";
  public static readonly cloneLabel: string = "Clone";
  public static readonly cloneStarting: string = "Starting the clone…";
  public static readonly cloneUrlEndPattern: RegExp = /[\\/]+$/u;
  public static readonly cloneUrlSeparators: readonly string[] = ["/", "\\", ":"];
  public static readonly cloneGitSuffixPattern: RegExp = /\.git$/iu;
  public static readonly cloneNameRefusedPattern: RegExp = /[\\/:*?"<>|\p{Cc}]/u;
  private static readonly clonePhases: Readonly<Record<ClonePhase, string>> = {
    [ClonePhase.Receiving]: "Receiving objects",
    [ClonePhase.Resolving]: "Resolving deltas",
    [ClonePhase.CheckingOut]: "Checking out files"
  };

  public static formatCloneSource(login: string, host: string): string {
    return `${login} · ${host}`;
  }

  public static formatCloneListMore(count: number): string {
    return `Showing the first ${count}; to clone another, enter its URL.`;
  }

  public static formatCloneListId(list: number): string {
    return `git-clone-repositories-${list}`;
  }

  public static formatClonePathId(list: string): string {
    return `${list}-path`;
  }

  public static formatCloneGroupId(list: string, index: number): string {
    return `${list}-owner-${index}`;
  }

  public static formatCloneOptionId(list: string, index: number): string {
    return `${list}-${index}`;
  }

  public static formatClonePhase(phase: ClonePhase, percent: number): string {
    return `${Resources.clonePhases[phase]} ${percent}%`;
  }

  public static formatCloneCancelFailed(reason: string): string {
    return `The Clone dialog couldn't cancel the clone: ${reason}`;
  }

  public static readonly moveUpTitle: string = "Move up";
  public static readonly moveDownTitle: string = "Move down";
  public static readonly filterRepositoriesLabel: string = "Filter repositories";
  public static readonly selectRepositoryLabel: string = "Select";
  public static readonly repositoryColumn: string = "Repository";
  public static readonly branchColumn: string = "Branch";
  public static readonly syncColumn: string = "Sync";
  public static readonly changesColumn: string = "Changes";
  public static readonly fetchedColumn: string = "Fetched";
  public static readonly pullRequestColumn: string = "Pull request";
  public static readonly checksColumn: string = "Checks";
  public static readonly openColumn: string = "Open";
  public static readonly ascendingSort: string = "ascending";
  public static readonly descendingSort: string = "descending";
  public static readonly ascendingIcon: IconName = "arrow_upward";
  public static readonly descendingIcon: IconName = "arrow_downward";
  public static readonly workspaceRowSelector: string = ".tr:not(.th)";
  public static readonly noPullRequest: string = "None";
  public static readonly pullRequestSignedOut: string = "Sign in";
  public static readonly pullRequestUnavailable: string = "Unavailable";
  public static readonly checksFailing: string = "Failing";
  public static readonly checksRunning: string = "Running";
  public static readonly checksPassing: string = "Passing";
  public static readonly noChecks: string = "None";
  public static readonly workspacePullRequestStates: Readonly<Record<GitPullRequestState, string>> = {
    [GitPullRequestState.Open]: "open",
    [GitPullRequestState.Draft]: "draft",
    [GitPullRequestState.Merged]: "merged",
    [GitPullRequestState.Closed]: "closed"
  };
  public static readonly neverFetched: string = "Never";
  public static readonly noRepositories: string = "No repositories here yet.";
  public static readonly noRepositoryMatches: string = "No repository matches the filter.";
  public static readonly upToDate: string = "Up to date";
  public static readonly noUpstreamShort: string = "No upstream";
  public static readonly upstreamGone: string = "Upstream gone";
  public static readonly changesTruncated: string = "Changes";
  public static readonly clean: string = "Clean";
  public static readonly fetching: string = "Fetching…";
  public static readonly noCommitsYet: string = "No commits yet";
  public static readonly workspaceViewsHeading: string = "Views";
  public static readonly workspaceHostsHeading: string = "Hosts";
  public static readonly workspaceViews: Readonly<Record<GitWorkspaceView, GitWorkspaceViewLabel>> = {
    [GitWorkspaceView.Behind]: new GitWorkspaceViewLabel("sync_problem", "Behind their upstream"),
    [GitWorkspaceView.Changed]: new GitWorkspaceViewLabel("edit_note", "With uncommitted changes"),
    [GitWorkspaceView.WaitingForReview]: new GitWorkspaceViewLabel("rate_review", "Waiting for review"),
    [GitWorkspaceView.AgentsAtWork]: new GitWorkspaceViewLabel("smart_toy", "Agents at work")
  };
  public static readonly hostSignedIn: string = "signed in";
  public static readonly hostSignIn: string = "Sign in";
  public static readonly plainGitHosts: Readonly<Record<RemoteTransport, string>> = {
    [RemoteTransport.Ssh]: "Plain Git over SSH",
    [RemoteTransport.Https]: "Plain Git over HTTPS",
    [RemoteTransport.File]: "Plain Git in a folder",
    [RemoteTransport.Other]: "Plain Git"
  };

  public static formatRemoteCount(count: number): string {
    return count === 1 ? "1 remote" : `${count} remotes`;
  }

  public static formatHostSettings(host: string): string {
    return `Open ${host} in Accounts and hosts`;
  }

  public static formatRepositoryCount(count: number, selected: number): string {
    const repositories: string = count === 1 ? "1 repository" : `${count} repositories`;
    return selected === 0 ? repositories : `${repositories} · ${selected} selected`;
  }

  public static formatWorkspacePullRequest(label: string, state: GitPullRequestState, isWaitingForReview: boolean, stateLabel: string | null = null): string {
    if (state === GitPullRequestState.Open && isWaitingForReview)
      return `Review ${label}`;
    return `${label} ${stateLabel?.toLowerCase() ?? Resources.workspacePullRequestStates[state]}`;
  }

  public static formatRemoveRepositories(count: number): string {
    return `Remove ${count}`;
  }

  public static formatSync(ahead: number, behind: number): string {
    const parts: readonly string[] = [ahead > 0 ? Resources.formatAhead(ahead) : "", behind > 0 ? Resources.formatBehind(behind) : ""].filter(t => t.length > 0);
    return parts.length === 0 ? Resources.upToDate : parts.join(" ");
  }

  public static formatChangedFileCount(files: number, isTruncated: boolean): string {
    if (files === 0)
      return isTruncated ? Resources.changesTruncated : Resources.clean;
    return files === 1 && !isTruncated ? "1 file" : `${files}${isTruncated ? "+" : ""} files`;
  }

  public static formatConflicts(conflicts: number): string {
    return conflicts === 1 ? "1 conflict" : `${conflicts} conflicts`;
  }

  public static readonly acrossHeading: string = "Across repositories";
  public static readonly needsYouHeading: string = "Needs you";
  public static readonly agentsAtWorkHeading: string = "Agents at work";
  public static readonly nothingNeedsYou: string = "Nothing across these repositories needs you.";
  public static readonly sharedBranchIcon: IconName = "link";
  public static readonly behindIcon: IconName = "sync_problem";
  public static readonly reviewIcon: IconName = "rate_review";
  public static readonly openLabel: string = "Open";
  public static readonly reviewLabel: string = "Review";
  public static readonly pushAllLabel: string = "Push all";
  public static readonly ownWorktree: string = "own worktree";
  public static readonly pushedVerb: string = "Pushed";
  public static readonly pulledVerb: string = "Pulled";
  public static readonly bulkNoUpstream: string = "it has no upstream on its remote";
  public static readonly bulkAddressUnread: string = "the address it pushes to couldn't be read";
  public static readonly bulkPushMoved: string = "its branch, last commit, upstream or remote changed since you confirmed";
  public static readonly bulkPullChanged: string = "its branch, last commit, upstream or remote changed since you chose Pull";
  public static readonly bulkBaseChanged: string = "it isn't on the branch and commit the page showed when you chose New branch";
  public static readonly stackIcon: IconName = "stacks";
  public static readonly bulkBranchNameRefused: string = "Git doesn't take that branch name";
  public static readonly newBranchIcon: IconName = "call_split";
  public static readonly newBranchText: string = "Each repository gets the branch at its current commit and switches to it:";
  public static readonly branchNameRefused: string = "Git doesn't take this as a branch name.";
  public static readonly scanText: string = "The ticked ones open:";
  public static readonly openFoundLabel: string = "Open the repositories found…";
  public static readonly initHereLabel: string = "Initialize repository";
  public static readonly keptCheckLimit: number = 4;
  public static readonly scanSuffixPattern: RegExp = /[\\/]+$/u;
  public static readonly tickAllLabel: string = "All";
  public static readonly scanRepositoryLimitText: string = "The list stops at the first 1000 repositories by name. Choose a folder further down to find the rest.";
  public static readonly scanFolderLimitText: string = "The look stopped after 10,000 folders. Choose a folder further down to find the rest.";
  public static readonly scanPrefixPattern: RegExp = /^[\\/]+/u;

  private static readonly countWords: readonly string[] = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

  public static formatCount(count: number): string {
    return Resources.countWords[count - 1] ?? String(count);
  }

  public static formatCountStart(count: number): string {
    const text: string = Resources.formatCount(count);
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  }

  public static formatNames(names: readonly string[]): string {
    return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.slice(-1).join("")}`;
  }

  public static formatSharedBranchTitle(count: number): string {
    return `One change in ${Resources.formatCount(count)} repositories`;
  }

  public static formatSharedBranchText(branch: string, repositories: readonly string[]): string {
    return `${branch} is open in ${Resources.formatNames(repositories)}.`;
  }

  public static formatOpenAll(count: number): string {
    return `Open all ${Resources.formatCount(count)}`;
  }

  public static readonly moreReviews: string = "More pull requests ask for your review than the host listed.";

  public static formatReviewRequest(label: string, repository: string, account: string | null): string {
    return Object.isNull(account) ? `Review ${label} · ${repository}` : `Review ${label} · ${repository} · ${account}`;
  }

  public static formatAgentWaiting(repository: string, name: string): string {
    return `Agent in ${repository} waits: ${name}`;
  }

  public static formatRepositoryConflicts(repository: string, conflicts: number): string {
    return `${repository}: ${Resources.formatCount(conflicts)} ${conflicts === 1 ? "conflict" : "conflicts"}`;
  }

  public static formatChecksFailing(repository: string, branch: string, failing: number): string {
    return `${repository} ${branch}: ${Resources.formatCount(failing)} ${failing === 1 ? "check" : "checks"} failing`;
  }

  public static formatBehindRepositories(count: number): string {
    return `${Resources.formatCountStart(count)} ${count === 1 ? "repository is" : "repositories are"} behind and can fast-forward`;
  }

  public static formatPullCount(count: number): string {
    return `Pull ${count}`;
  }

  public static formatRun(repository: string, name: string): string {
    return `${repository} · ${name}`;
  }

  public static formatFetchAllNote(atOnce: number): string {
    return `Fetch all runs ${Resources.formatCount(atOnce)} repositories at a time, in the background, and never changes a working folder.`;
  }

  public static formatPushAllTitle(branch: string): string {
    return `Push ${branch}?`;
  }

  public static readonly pushAllText: string = "Each push sends the branch to its upstream as the toolbar's Push does, never forced, with the repository's hooks; a failure stops only its own repository.";

  // The places are where the push goes, which can differ from where a fetch comes from; an empty one has no host to name.
  public static formatPushTarget(repository: string, branch: string, upstream: string, places: readonly string[]): string {
    const named: readonly string[] = places.map(t => t.length === 0 ? "an address without a host name" : t);
    return `${repository}: ${branch} to ${upstream}${named.length === 0 ? "" : ` on ${named.join(" and ")}`}`;
  }

  public static formatPushSkipped(repository: string, branch: string): string {
    return `${repository}: skipped, since ${branch} has no upstream on its remote`;
  }

  public static formatRemotePrefix(remote: string): string {
    return `${remote}/`;
  }

  public static formatPushUnread(repository: string): string {
    return `${repository}: skipped, since the address it pushes to couldn't be read`;
  }

  public static formatBulkBranchExists(name: string): string {
    return `it already has a branch ${name}`;
  }

  public static formatBranchedVerb(name: string): string {
    return `Created ${name} in`;
  }

  public static formatPullChosen(count: number): string {
    return `Pull ${count}`;
  }

  public static formatNewBranchIn(count: number): string {
    return `New branch in ${count}`;
  }

  public static formatScanTitle(count: number, folder: string): string {
    return `${Resources.formatCountStart(count)} ${count === 1 ? "repository" : "repositories"} in ${Resources.formatHistoryTitle(folder)}`;
  }

  public static formatScanning(folder: string): string {
    return `Looking for repositories in ${Resources.formatHistoryTitle(folder)}…`;
  }

  public static formatScanUnreadable(folder: string): string {
    return `Git can't read ${Resources.formatHistoryTitle(folder)}.`;
  }

  public static formatNoRepositoryInFirst(folder: string): string {
    return `No repository in the first 10,000 folders under ${Resources.formatHistoryTitle(folder)}. Choose a folder further down.`;
  }

  public static formatNoRepositoryFound(folder: string): string {
    return `No repository in ${Resources.formatHistoryTitle(folder)} or the folders under it.`;
  }

  public static formatNewBranchTitle(count: number): string {
    return `New branch in ${Resources.formatCount(count)} ${count === 1 ? "repository" : "repositories"}`;
  }

  public static formatPullRequestLinkTitle(text: string, title: string): string {
    return `${text}: ${title}`;
  }

  public static formatStackedOn(text: string, under: string): string {
    return `${text} · on ${under}`;
  }

  public static formatStack(repository: string, labels: readonly string[]): string {
    return `${repository}: ${labels.join(", then ")}: merge in order, ${labels.slice(0, 1).join("")} first`;
  }

  public static formatBulkDone(verb: string, repositories: readonly string[]): string {
    return `${verb} ${Resources.formatNames(repositories)}.`;
  }

  public static formatBulkSkipped(repository: string, reason: string): string {
    return `Skipped ${repository}: ${reason}.`;
  }

  public static formatBulkFailed(repository: string, reason: string): string {
    return `${repository} failed: ${reason}`;
  }

  public static readonly pullRequestCommitsLabel: string = "Commits";
  public static readonly pullRequestNoCommits: string = "No commits.";
  public static readonly pullRequestCommitsCapped: string = "Showing the latest 250.";
  public static readonly pullRequestMoreMark: string = "+";
  public static readonly pullRequestFilesLabel: string = "Files";
  public static readonly pullRequestNoFiles: string = "No changed files.";
  public static readonly pullRequestFilesOpenHint: string = "Open this repository in Git to see each file's changes.";
  public static readonly pullRequestFilesFetchHint: string = "Fetch to see each file's changes.";
  public static readonly pullRequestFilesFetchFailed: string = "The fetch didn't finish. Try again to see each file's changes.";
  public static readonly pullRequestFileLetters: Readonly<Record<FileChangeKind, string>> = {
    [FileChangeKind.Added]: "A", [FileChangeKind.Modified]: "M", [FileChangeKind.Deleted]: "D", [FileChangeKind.Renamed]: "R"
  };
  public static readonly pullRequestConflictsLabel: string = "Conflicts";
  public static readonly pullRequestNoConflicts: string = "No conflicts.";
  public static readonly pullRequestConflictsCapped: string = "Showing the first 100.";

  public static formatHostRequestFailed(host: string, method: string, reason: string): string {
    return `The ${host} module's ${method} request failed: ${reason}`;
  }

  public static formatLinkFailed(url: string, reason: string): string {
    return `The Git view couldn't open ${url}: ${reason}`;
  }

  public static formatHostLinkFailed(host: string, url: string, reason: string): string {
    return `The ${host} module couldn't open ${url}: ${reason}`;
  }

  public static formatPullRequestCommitsReading(host: string): string {
    return `Reading the commits on ${host}.`;
  }

  public static formatPullRequestCommitsUnanswered(host: string): string {
    return `${host} didn't answer. Try again to read the commits.`;
  }

  public static formatPullRequestFilesReading(host: string): string {
    return `Reading the files on ${host}.`;
  }

  public static formatPullRequestFilesUnanswered(host: string): string {
    return `${host} didn't answer. Try again to read the files.`;
  }

  public static formatPullRequestConflictsReading(host: string): string {
    return `Reading the conflicts on ${host}.`;
  }

  public static formatPullRequestConflictsUnanswered(host: string): string {
    return `${host} didn't answer. Try again to read the conflicts.`;
  }

  public static formatPullRequestFileMovedFrom(path: string): string {
    return ` from ${path}`;
  }

  public static formatThreadsReading(host: string): string {
    return `Reading the comments on ${host}.`;
  }

  public static formatThreadsUnanswered(host: string): string {
    return `${host} didn't answer. Try again to read the comments.`;
  }

  public static formatThreadWriteUnanswered(host: string): string {
    return `${host} didn't answer, so this may have gone through. Refresh before you try again.`;
  }

  public static formatOlderComments(host: string): string {
    return `Showing the newest comments. Older ones are on ${host}.`;
  }

  public static formatOpenThreads(count: number): string {
    return count === 1 ? "1 open thread" : `${count} open threads`;
  }

  public static formatCommentCount(count: number): string {
    return count === 1 ? "1 comment" : `${count} comments`;
  }

  public static formatThreadPlace(afterState: boolean, path: string | null, line: number | null): string {
    const comment: string = afterState ? " comment" : "Comment";
    if (Object.isNull(path))
      return comment;
    const name: string = path.slice(path.lastIndexOf("/") + 1);
    return Object.isNull(line) ? `${comment} on ${name}` : `${comment} on ${name}, line ${line}`;
  }

  public static formatPullRequestFilesCapped(count: number): string {
    return `Showing the first ${String(count)}.`;
  }

  public static formatOpenPullRequestConflict(path: string): string {
    return `Open the conflicts in Git, at ${path}`;
  }

  public static formatPullRequestCommitAge(milliseconds: number): string | null {
    const minutes: number = Math.max(1, Math.floor(milliseconds / 60_000));
    if (minutes < 60)
      return `${minutes} min`;
    const hours: number = Math.floor(minutes / 60);
    if (hours < 24)
      return `${hours} h`;
    const days: number = Math.floor(hours / 24);
    return days <= 30 ? `${days} d` : null;
  }
}
