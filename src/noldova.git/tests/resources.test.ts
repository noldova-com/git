/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ConflictKind, FileChange, FileState, GitNames, LineKind, OperationKind, SigningFormat, UndoMode } from "@noldova/git.protocol";

import { CapturedChange } from "../src/enums/captured-change.ts";
import { TreeWatch } from "../src/enums/tree-watch.ts";
import { GitVersion } from "../src/models/git-version.ts";
import { OperationHead } from "../src/models/operation-head.ts";
import { Resources } from "../src/resources.ts";

describe("Resources", () => {
  test("watches a whole worktree on Windows and macOS, each folder on Linux, and none on a system it names no watch for", () => {
    assert.deepEqual(["win32", "darwin", "linux", "aix"].map(t => Resources.treeWatchOf(t)), [TreeWatch.Whole, TreeWatch.Whole, TreeWatch.Folders, TreeWatch.None]);
  });

  test("hold the texts people read", () => {
    assert.equal(Resources.indexLocked, "Git found an index.lock in the repository. If another Git process is still running, let it finish, then try again.");
    assert.equal(Resources.outputLimitInvalid, "The output limit must be a whole number of bytes above zero.");
    assert.equal(Resources.timeLimitInvalid, "The time limit must be a whole number of milliseconds above zero.");
    assert.equal(Resources.lineCountsPart, "line counts");
    assert.equal(Resources.commitsPart, "commits");
    assert.equal(Resources.worktreesPart, "worktrees");
    assert.equal(Resources.refsPart, "refs");
    assert.equal(Resources.gitTooOld, "The Git module needs git 2.39 or later.");
    assert.equal(Resources.worktreeListTooLarge, "The repository's worktree list is longer than the module reads.");
    assert.equal(Resources.changesTooLarge, "The worktree has more changes than the module reads, so it can't ask to remove it.");
    assert.equal(Resources.changesUnreadable, "A changed file in the worktree can't be read, so the module can't ask to remove it.");
    assert.equal(Resources.changesTooSlow, "The worktree's changed files took too long to read, so the module can't ask to remove it.");
    assert.equal(Resources.worktreeMissing, "No worktree belongs to this key. Create it first.");
    assert.equal(Resources.keyInOtherRepository, "This key already has a worktree in another repository.");
    assert.equal(Resources.staleRemoval, "The worktree changed after the request was answered, so it was kept. Ask again.");
    assert.equal(Resources.lockReason, "In use by the Git module; remove it through the app that made it.");
    assert.equal(Resources.moduleId, "git");
    assert.equal(Resources.removeWorktreeAction, "git.removeWorktree");
    assert.equal(Resources.worktreeOutcomeUnknown, "The call was cancelled while the worktree was changing. Read it again before trying again.");
    assert.equal(Resources.worktreeWithdrawn, "The call ended before its request was answered, so nothing changed.");
    assert.equal(Resources.mainProcessOnly, "Only the app writes to a repository for a person's own click; an agent's write goes through its tools.");
    assert.equal(Resources.statusMoved, "The repository changed since the status the write is based on, so nothing ran. Read the status again.");
    assert.equal(Resources.pushDestinationMoved, "The address this repository pushes to changed, so nothing was pushed. Check the remote before you push again.");
    assert.equal(Resources.statusPageMoved, "The status changed while its pages were read, so the page is gone. Read the status again.");
    assert.equal(Resources.requestMoved, "What the request showed changed before the write ran, so nothing ran. Read the status again.");
    assert.equal(Resources.outcomeUnknown, "The write was cancelled or ran out of time after git started, so whether it happened is unknown. Read the status again before any retry.");
    assert.equal(Resources.requestDenied, "The person didn't allow the write, so nothing ran.");
    assert.equal(Resources.requestExpired, "Nobody answered the request in time, so nothing ran.");
    assert.equal(Resources.requestWithdrawn, "The call was cancelled before the person answered, so nothing ran.");
    assert.equal(Resources.requestTooLarge, "The write is too large for a request to show exactly, so it wasn't asked and nothing ran.");
    assert.equal(Resources.commitDuringOperation, "A merge, rebase, cherry-pick or revert is in progress, so an agent's commit isn't asked: git would take its author and parents from the operation. The person finishes it in the Git view, or aborts it.");
    assert.equal(Resources.switchDuringOperation, "A merge, rebase, cherry-pick or revert is in progress, so the module doesn't switch branches. Finish or abort it first.");
    assert.equal(Resources.changesLabel, "Changes");
    assert.equal(Resources.commitConflicts, "Some files still have conflicts. Resolve them and stage them before committing.");
    assert.equal(Resources.nothingStaged, "Nothing is staged to commit.");
    assert.equal(Resources.messageLabel, "Message");
    assert.equal(Resources.filesLabel, "Files");
    assert.equal(Resources.authorLabel, "Author");
    assert.equal(Resources.hooksLabel, "Hooks that may run");
    assert.equal(Resources.noHooks, "None");
    assert.equal(Resources.unknownHooks, "Unknown: the hooks couldn't be read, so any of them may run");
    assert.equal(Resources.hooksUnreadable, "The repository's hooks couldn't be read.");
    assert.equal(Resources.filtersLabel, "Filters that will run");
    assert.equal(Resources.commitHookFailed, "git commit failed, and the repository has hooks that can refuse a commit; their output comes with the failure as untrusted text.");
    assert.equal(Resources.pushDetached, "HEAD is detached, so there's no branch to push. Switch to a branch first.");
    assert.equal(Resources.pushNoRemote, "The branch has no remote to push to: it names none, and the repository has none or several.");
    assert.equal(Resources.nothingToPush, "The branch has no commits that its upstream doesn't have.");
    assert.equal(Resources.pushBehind, "The upstream has commits the branch doesn't, as of the last fetch. Pull first, then push.");
    assert.equal(Resources.upstreamNotSet,
      "The push went through, but git couldn't set the remote branch as the branch's upstream; its output comes with the failure as untrusted text.");
    assert.equal(Resources.pushRejected, "The remote refused the push; git's output comes with the failure as untrusted text.");
    assert.equal(Resources.pushHostKeyUnknown, "Git doesn't know the remote's host key, or it changed, so it stopped. The module never trusts a host key for you: check the key on the server, then connect once from your terminal.");
    assert.equal(Resources.pushKeyRefused, "The remote refused your SSH key. Add your public key to the server, or load the right key into ssh-agent, then try again.");
    assert.equal(Resources.pushCredentialsNeeded, "The remote asked for a name or password, and Git has no credential helper to answer it without a terminal. Set one up, such as Git Credential Manager.");
    assert.equal(Resources.remoteLabel, "Remote");
    assert.equal(Resources.branchLabel, "Branch");
    assert.equal(Resources.commitsLabel, "Commits");
    assert.equal(Resources.noteLabel, "Note");
    assert.equal(Resources.defaultNeverAlways, "The default branch is never allowed always.");
    assert.equal(Resources.pullDetached, "HEAD isn't on a branch, so there's nothing to pull into.");
    assert.equal(Resources.pullNoUpstream, "This branch has no upstream to pull from, or its upstream is gone. Publish it first.");
    assert.equal(Resources.pullConflicts, "Finish the merge or other operation in progress, and resolve and stage its conflicts, before pulling.");
    assert.equal(Resources.pullDiverged,
      "This branch and its upstream each have commits the other doesn't, so a pull can't fast-forward it. Merge or rebase it: in History, drag the upstream onto the branch.");
    assert.equal(Resources.filterNotSwitchable, "The repository's configuration names a filter whose name the module can't switch off, so it doesn't read the folder.");
  });

  test("format the texts that name a program, a time or a folder", () => {
    assert.equal(Resources.formatNotStarted("git"), "git isn't found or can't be started.");
    assert.equal(Resources.formatTimedOut("gh", 500), "gh did not finish within 500 ms, so it was stopped.");
    assert.equal(Resources.formatFolderNotAbsolute("git folder"), "The git folder must be an absolute path.");
    assert.equal(Resources.formatUnreadable("status", "an unknown file state"), "git status printed an unknown file state that the module can't read.");
    assert.equal(Resources.formatNotARepository("/work"), "/work isn't inside a git repository with a working tree.");
    assert.equal(Resources.formatUnsafeRepository("/work"),
      "Git refuses the repository at /work, since another user owns it. If you trust it, add it to safe.directory in your git configuration; the module never does.");
    assert.equal(Resources.formatGitFailed("status"), "git status failed; its output comes with the failure as untrusted text.");
    assert.equal(Resources.formatOperationLeft("rebase", OperationKind.Rebase, true), "The rebase failed, and a rebase is in progress. Continue or abort it yourself.");
    assert.equal(Resources.formatOperationLeft("cherry-pick", OperationKind.CherryPick), "The cherry-pick failed, and a cherry-pick is in progress. Continue or abort it yourself.");
    assert.equal(Resources.formatOperationLeft("cherry-pick", OperationKind.Rebase, true), "The cherry-pick failed, and a rebase is in progress. Continue or abort it yourself.");
    assert.equal(Resources.formatRefreshFailed("/work", "boom"), "Couldn't refresh the status of the worktree at /work: boom");
    assert.equal(Resources.formatWatchFailed("/work/.git", "boom"),
      "Couldn't watch /work/.git, so the module checks the worktree for changes every few seconds instead: boom");
    assert.equal(Resources.formatWatchCookie("1f", ".lock"), "noldova-watch-1f.lock");
    assert.equal(Resources.formatCookieUnseen("/work/.git"),
      "Didn't hear the watch of /work/.git start within a few seconds, so the module counts it as started and checks the worktree every few seconds while it is shown.");
    assert.equal(Resources.formatCookieUnwritten("/work/.git", "boom"),
      "Couldn't write the file that confirms the watch of /work/.git has started, so the module counts it as started within a few seconds: boom");
  });

  test("format the texts of a write's refusals and requests, counting one and many", () => {
    assert.equal(Resources.formatAlreadyOnBranch("main"), "HEAD is already on main.");
    assert.equal(Resources.formatSaveFoundCutShort("a.txt", "/r/a.txt"),
      "The last save of a.txt didn't finish, so the file may be missing text. Its old text is in /r/a.txt. Take what you need from it, then delete it.");
    for (const code of ["ENOSPC", "EDQUOT"])
      assert.equal(Resources.formatSaveFailed(code), "The file couldn't be saved, so it keeps its old text. "
        + "The disk with the file or the repository's git folder is full, or your share of it is. Make room, then save again.");
    assert.equal(Resources.formatSaveFailed("EIO"),
      "The file couldn't be saved, so it keeps its old text. The system reported the error EIO. Save it again, and check the disk if that fails too.");
    assert.equal(Resources.formatSaveFailed(null), "The file couldn't be saved, so it keeps its old text. Save it again.");
    assert.equal(Resources.formatSaveCutShort(null),
      "The file couldn't be saved whole, and its old text couldn't be put back or kept. Copy your text from the document before you close it.");
    assert.equal(Resources.formatSaveCutShort("/r/a.txt"),
      "The file couldn't be saved whole, and its old text couldn't be put back. The old text is in /r/a.txt. "
        + "Take what you need from it, then delete it.");
    assert.equal(Resources.formatCaptureFailed("Later", null, CapturedChange.Discard), "The checkpoint before this change couldn't be taken, so nothing was changed. (Later)");
    assert.equal(Resources.formatCaptureFailed("TooLarge", null, CapturedChange.Discard), "The checkpoint before this change couldn't be taken, so nothing was changed. "
      + "The files it changes are over the checkpoint's size limit together: choose fewer files, or move the large ones out of the repository's folder first.");
    assert.deepEqual([0, 1023, 1024, 1536, 512 * 1024 * 1024, 1024 * 1024 * 1024, 3 * 1024 * 1024 * 1024 * 1024 * 1024].map(t => Resources.formatByteSize(t)),
      ["0 bytes", "1023 bytes", "1 KiB", "1.5 KiB", "512 MiB", "1 GiB", "3072 TiB"]);
    assert.equal(Resources.formatStoredNameUnmatched("docs/a.md"),
      "docs/a.md isn't stored in the folder under one name that matches it, so its checkpoint couldn't hold it, and nothing was changed. Read the status again, or rename the file in the folder to the name Git shows.");
    assert.equal(Resources.formatBranchCheckedOut("next"), "next is checked out in another worktree, so git didn't switch to it.");
    assert.equal(Resources.formatBaseInvalid("main~9"), "main~9 isn't a commit in the repository.");
    assert.equal(Resources.formatBranch("1f"), "noldova/1f");
    assert.equal(Resources.formatBranchExists("noldova/1f"), "The branch noldova/1f already exists. Choose a new name.");
    assert.equal(Resources.formatBranchInvalid("a..b"), "a..b isn't a valid branch name.");
    assert.equal(Resources.formatBranchKept("noldova/1f"), "The worktree was removed, but git kept its branch noldova/1f; git's output says why.");
    assert.equal(Resources.formatUndoSettingsKept(["feature", "topic"]), "The write was undone, but git kept the settings of feature, topic; git's output says why.");
    assert.equal(Resources.formatBranchUnmerged("noldova/1f"), "The worktree was removed, but git kept its branch noldova/1f, which holds commits that aren't merged.");
    assert.equal(Resources.formatWorktreeBranchCheckedOut("noldova/1f"), "The branch noldova/1f is already checked out in another worktree.");
    assert.equal(Resources.formatCleared("/w/1f"), "Cleared the record of the worktree at /w/1f, whose folder or git entry is gone or was never completed.");
    assert.equal(Resources.formatColumnInvalid("key"), "The module's worktree records hold an invalid key.");
    assert.equal(Resources.formatLockedElsewhere("/w/1f"), "Another tool locked the worktree at /w/1f, so the module leaves it alone.");
    assert.equal(Resources.formatNotOurs("/w/1f"), "Left alone the worktree at /w/1f, which the module didn't make.");
    assert.equal(Resources.formatReconcileFailed("/w/1f", "Error: gone"), "Couldn't check /w/1f at activation: Error: gone");
    assert.equal(Resources.formatPushUpstreamMismatch("feat", "origin/main"), "feat tracks origin/main, a branch of another name, and a push only goes to a branch of the same name. Set its upstream to one, or push it from a terminal.");
    assert.equal(Resources.formatSwitchTitle("main", "next"), "Switch from main to next");
    assert.equal(Resources.formatSwitchTitle(null, "next"), "Switch from a detached HEAD to next");
    assert.equal(Resources.formatSwitchNewTitle("main", "feature", "origin/feature"), "Switch from main to feature, a new branch tracking origin/feature");
    assert.equal(Resources.formatSwitchNewTitle(null, "feature", "upstream/feature"), "Switch from a detached HEAD to feature, a new branch tracking upstream/feature");
    assert.equal(Resources.formatRemoteBranchRef("origin", "feature/a"), "refs/remotes/origin/feature/a");
    assert.equal(Resources.formatUnstagedStay(0, false), "There are no unstaged changes.");
    assert.equal(Resources.formatUnstagedStay(1, false), "Your 1 unstaged change stays in the folder. Git refuses the switch if one of them would be overwritten.");
    assert.equal(Resources.formatUnstagedStay(3, false), "Your 3 unstaged changes stay in the folder. Git refuses the switch if one of them would be overwritten.");
    assert.equal(Resources.formatUnstagedStay(10_000, true), "Your unstaged changes stay in the folder: 10000 unstaged changes and maybe more, since the status was cut short. Git refuses the switch if one of them would be overwritten.");
    assert.equal(Resources.formatChangesInTheWay(["a.txt", "b.txt"], 2), "Switching would overwrite your changes to a.txt, b.txt, so git didn't switch. Commit or stash them first.");
    assert.equal(Resources.formatChangesInTheWay(["a.txt"], 2), "Switching would overwrite your changes to a.txt and 1 other, so git didn't switch. Commit or stash them first.");
    assert.equal(Resources.formatChangesInTheWay(["a.txt"], 4), "Switching would overwrite your changes to a.txt and 3 others, so git didn't switch. Commit or stash them first.");
    assert.equal(Resources.formatPullChangesInTheWay(["a.txt"], 1), "Pulling would overwrite your changes to a.txt, so git didn't pull. Commit or stash them first.");
    assert.equal(Resources.formatPullChangesInTheWay(["a.txt"], 3), "Pulling would overwrite your changes to a.txt and 2 others, so git didn't pull. Commit or stash them first.");
    assert.equal(Resources.formatStageTitle(1), "Stage 1 path");
    assert.equal(Resources.formatStageTitle(2), "Stage 2 paths");
    assert.equal(Resources.formatUnstageTitle(1), "Unstage 1 path");
    assert.equal(Resources.formatUnstageTitle(3), "Unstage 3 paths");
    assert.equal(Resources.formatCreateBranchTitle("feature"), "Create the branch feature and switch to it");
    assert.equal(Resources.formatCommitTitle(1, "main"), "Commit 1 file to main");
    assert.equal(Resources.formatCommitTitle(2, null), "Commit 2 files on a detached HEAD");
    assert.equal(Resources.formatAmendTitle(1, "main"), "Amend the last commit on main, adding 1 file");
    assert.equal(Resources.formatAmendTitle(2, null), "Amend the last commit on a detached HEAD, adding 2 files");
    assert.equal(Resources.formatAuthor("Ann <ann@example.invalid>"), "Ann <ann@example.invalid> (from your Git settings)");
    assert.equal(Resources.formatPushTitle(1, "origin", "main"), "Push 1 commit to origin/main");
    assert.equal(Resources.formatPushTitle(2, "nas", "notes-sync"), "Push 2 commits to nas/notes-sync");
    assert.equal(Resources.formatPushBranch("main", true, false), "main, the repository's default branch");
    assert.equal(Resources.formatPushBranch("main", true, true), "main, the repository's default branch");
    assert.equal(Resources.formatPushBranch("feature", false, true), "feature (made by this teammate)");
    assert.equal(Resources.formatPushBranch("feature", false, false), "feature");
    assert.equal(Resources.formatMoreCommits(1), "…and 1 more commit");
    assert.equal(Resources.formatMoreCommits(5), "…and 5 more commits");
  });

  test("hold the module's canonical values: git arguments, limits, tokens and patterns", () => {
    assert.equal(Resources.utf8Encoding, "utf8");
    assert.equal(Resources.latin1Encoding, "latin1");
    assert.equal(Resources.readFlag, "r");
    assert.deepEqual(Resources.hooksPathArguments, ["rev-parse", "--path-format=absolute", "--git-path", "hooks"]);
    assert.equal(Resources.executableModeBits, 0o111);
    assert.deepEqual(Resources.hookStarts.win32, ["#!", "MZ"]);
    assert.deepEqual([Resources.hookStarts.linux, Resources.hookStarts.darwin], [[], []]);
    assert.deepEqual(Object.values(Resources.streamNames).map(t => [t.test("a.txt::$DATA"), t.test("a.txt")]),
      Object.keys(Resources.streamNames).map(t => [t === "win32", false]));
    assert.equal(Resources.hookStartLength, 2);
    assert.equal(Resources.hexEncoding, "hex");
    assert.equal(Resources.base64Encoding, "base64");
    assert.deepEqual([Resources.gravatarAddress, Resources.gravatarSizeParameter, Resources.gravatarSize, Resources.gravatarDefaultParameter, Resources.gravatarNoDefault],
      ["https://www.gravatar.com/avatar/", "s", "64", "d", "404"]);
    assert.deepEqual([Resources.gravatarAccept, Resources.gravatarTypes, Resources.gravatarUserAgent, Resources.gravatarDeadline, Resources.maximumGravatarBytes,
      Resources.gravatarCacheSize], ["image/png, image/jpeg, image/gif, image/webp", ["image/png", "image/jpeg", "image/gif", "image/webp"], "Noldova-Git", 5_000, 65_536, 500]);
    assert.deepEqual([Resources.acceptHeader, Resources.userAgentHeader, Resources.contentTypeHeader, Resources.mediaTypeParameterSeparator, Resources.refuseRedirect,
      Resources.notFoundStatus], ["Accept", "User-Agent", "Content-Type", ";", "error", 404]);
    assert.deepEqual([Resources.formatGravatarRefused(500), Resources.formatGravatarDropped("why"), Resources.formatDataAddress("image/png", "AQID")],
      ["Gravatar answered 500", "A Gravatar picture isn't shown: why.", "data:image/png;base64,AQID"]);
    assert.equal(Resources.gitReadMilliseconds, 30_000);
    assert.equal(Resources.headRevision, "HEAD");
    assert.equal(Resources.commitPeel, "^{commit}");
    assert.equal(Resources.branchRefsPrefix, "refs/heads/");
    assert.equal(Resources.remoteRefsPrefix, "refs/remotes/");
    assert.equal(Resources.repositoryFolderName, "repository");
    assert.equal(Resources.shownFilesLimit, 10);
    assert.equal(Resources.statusEntriesLimit, 10_000);
    assert.deepEqual(Resources.worktreeListArguments, ["worktree", "list", "--porcelain", "-z"]);
    assert.equal(Resources.listOutputBytes, 32 * 1024 * 1024);
    assert.equal(Resources.writeOutputBytes, 1024 * 1024);
    assert.equal(Resources.checkoutMilliseconds, 120_000);
    assert.equal(Resources.worktreeAddMilliseconds, 600_000);
    assert.equal(Resources.worktreeIdBytes, 8);
    assert.deepEqual(Resources.worktreeStatusArguments, ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignore-submodules=none"]);
    assert.deepEqual(Resources.readCommitArguments, ["rev-parse", "--verify", "--quiet"]);
    assert.deepEqual(Resources.checkRefFormatArguments, ["check-ref-format"]);
    assert.deepEqual(Resources.showRefArguments, ["show-ref", "--verify", "--quiet"]);
    assert.equal(Resources.refMissingExitCode, 1);
    assert.deepEqual(Resources.worktreeAddArguments, ["worktree", "add", "--lock", "--reason", Resources.lockReason]);
    assert.deepEqual(Resources.worktreeUnlockArguments, ["worktree", "unlock"]);
    assert.deepEqual(Resources.worktreeRemoveArguments, ["worktree", "remove", "--force"]);
    assert.deepEqual(Resources.deleteBranchArguments, ["branch", "-d"]);
    assert.deepEqual([Resources.renameBranchArguments, Resources.createTagArguments, Resources.deleteTagArguments, Resources.updateRefCommand, Resources.noOldValue, Resources.formatTagRef("v1")],
      [["branch", "--move"], ["update-ref"], ["update-ref", "-d"], "update-ref", "", "refs/tags/v1"]);
    assert.deepEqual([Resources.applyCachedArguments, Resources.standardInput, Resources.applyCommand, Resources.formatHunkHeader("3", 2, "4", 1)],
      [["apply", "--cached", "--recount", "--whitespace=nowarn"], "-", "apply", "@@ -3,2 +4,1 @@\n"]);
    assert.deepEqual([[...Resources.patchStartMark], [...Resources.firstHunkMark], Resources.oldFileMark, Resources.newFileMark],
      [[0, ...Buffer.from("diff --git ")], [...Buffer.from("\n@@ -")], "--- ", "+++ "]);
    assert.deepEqual(Resources.readUpstreamArguments, ["for-each-ref", "--format=%(upstream)"]);
    assert.deepEqual(Resources.isAncestorArguments, ["merge-base", "--is-ancestor"]);
    assert.equal(Resources.notAncestorExitCode, 1);
    assert.equal(Resources.newBranchOption, "-b");
    assert.equal(Resources.worktreesMigrationId, "create-worktrees");
    assert.equal(Resources.createWorktreesTable, "CREATE TABLE worktrees (key TEXT PRIMARY KEY, repository TEXT NOT NULL, path TEXT NOT NULL UNIQUE, branch TEXT NOT NULL, base TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('Pending', 'Ready'))) STRICT");
    assert.equal(Resources.selectWorktree, "SELECT key, repository, path, branch, base, state FROM worktrees WHERE key = ?");
    assert.equal(Resources.selectWorktrees, "SELECT key, repository, path, branch, base, state FROM worktrees ORDER BY key");
    assert.equal(Resources.insertWorktree, "INSERT INTO worktrees (key, repository, path, branch, base, state) VALUES (?, ?, ?, ?, ?, ?)");
    assert.equal(Resources.markWorktree, "UPDATE worktrees SET state = ? WHERE key = ?");
    assert.equal(Resources.deleteWorktree, "DELETE FROM worktrees WHERE key = ?");
    assert.equal(Resources.keyColumn, "key");
    assert.equal(Resources.repositoryColumn, "repository");
    assert.equal(Resources.pathColumn, "path");
    assert.equal(Resources.branchColumn, "branch");
    assert.equal(Resources.baseColumn, "base");
    assert.equal(Resources.stateColumn, "state");
    assert.equal(Resources.worktreesReadBytes, 4 * 1024 * 1024);
    assert.equal(Resources.worktreeListCommand, "worktree list");
    assert.equal(Resources.gitCommandLength, 2);
    assert.deepEqual(Resources.zeroIdPattern, /^0+$/v);
    assert.equal(Resources.branchesReadBytes, 8 * 1024 * 1024);
    assert.deepEqual(Resources.branchHeadsArguments, ["for-each-ref", "--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)%09%(committerdate:unix)%09%(upstream:track,nobracket)%00",
      "refs/heads"]);
    assert.equal(Resources.trackSeparator, "\t");
    assert.deepEqual([Resources.aheadPattern.exec("ahead 3, behind 2")?.[1], Resources.behindPattern.exec("ahead 3, behind 2")?.[1]], ["3", "2"]);
    assert.deepEqual(Resources.currentBranchArguments, ["symbolic-ref", "--quiet", "HEAD"]);
    assert.deepEqual(Resources.remotesArguments, ["remote"]);
    assert.deepEqual(Resources.remoteHeadsArguments,
      ["for-each-ref", "--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)%09%(committerdate:unix)%00", "refs/remotes"]);
    assert.deepEqual(Resources.remoteTracksArguments, ["for-each-ref", "--format=%(refname)%09%(ahead-behind:HEAD)%00", "refs/remotes"]);
    assert.deepEqual(Resources.headCommitCheckArguments, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    assert.equal(Resources.noCommitExitCode, 1);
    assert.equal(Resources.revParseCommand, "rev-parse");
    assert.deepEqual(Resources.aheadBehindVersion, new GitVersion(2, 41));
    assert.deepEqual([Resources.remoteTrackPattern.exec("refs/remotes/origin/a/b\t3 12")?.slice(1), Resources.remoteTrackPattern.exec("refs/remotes/origin/t")?.slice(1),
      Resources.remoteTrackPattern.exec("refs/remotes/origin/a\t3")], [["origin/a/b", "3", "12"], ["origin/t", undefined, undefined], null]);
    assert.equal(Resources.forEachRefCommand, "for-each-ref");
    assert.equal(Resources.remoteCommand, "remote");
    assert.equal(Resources.remoteUrlPart, "a remote URL");
    assert.equal(Resources.outputPart, "text where bytes were expected");
    assert.equal(Resources.symbolicRefCommand, "symbolic-ref");
    assert.equal(Resources.notSymbolicExitCode, 1);
    assert.equal(Resources.remoteHeadSuffix, "/HEAD");
    assert.equal(Resources.recordSeparator, "\0");
    assert.deepEqual(Resources.linePattern, /\r?\n/v);
    assert.equal(Resources.postCheckoutHook, "post-checkout");
    assert.equal(Resources.postIndexChangeHook, "post-index-change");
    assert.equal(Resources.referenceTransactionHook, "reference-transaction");
    assert.deepEqual(Resources.checkoutHooks, [Resources.postCheckoutHook, Resources.postIndexChangeHook, Resources.referenceTransactionHook]);
    assert.deepEqual(Resources.moveHooks, [Resources.postIndexChangeHook, Resources.referenceTransactionHook]);
    assert.equal(Resources.posixSeparator, "/");
    assert.equal(Resources.nulByte, 0);
    assert.equal(Resources.spaceByte, 0x20);
    assert.deepEqual(Resources.statusFieldCounts, new Map([["1", 8], ["2", 9], ["u", 10], ["?", 1], ["!", 1]]));
    assert.equal(Resources.renamedEntryKind, "2");
    assert.equal(Resources.lineOutputBytes, 64 * 1024);
    assert.equal(Resources.configOutputBytes, 1024 * 1024);
    assert.equal(Resources.diffOutputBytes, 64 * 1024 * 1024);
    assert.equal(Resources.indexWriteMilliseconds, 60_000);
    assert.equal(Resources.longWriteMilliseconds, 300_000);
    assert.equal(Resources.changeDebounceMilliseconds, 200);
    assert.equal(Resources.changePollMilliseconds, 5_000);
    assert.equal(Resources.cookieTouchMilliseconds, 100);
    assert.deepEqual(Resources.watchedGitFiles, ["HEAD", "index"]);
    assert.deepEqual(Resources.branchRefsFolder, ["refs", "heads"]);
    assert.equal(Resources.packedRefsFile, "packed-refs");
    assert.deepEqual([Resources.reftableFolder, Resources.reftableListFile, Resources.reftableStorage], ["reftable", "tables.list", "reftable"]);
    assert.deepEqual(Resources.refStorageArguments, ["config", "--get", "extensions.refStorage"]);
    assert.equal(Resources.lockExtension, ".lock");
    assert.equal(Resources.watchCookiePrefix, "noldova-watch-");
    assert.equal(Resources.digestAlgorithm, "sha256");
    assert.equal(Resources.digestLengthBytes, 8);
    assert.equal(Resources.missingDigestToken, "missing");
    assert.equal(Resources.otherDigestToken, "other");
    assert.equal(Resources.linkDigestPrefix, "link:");
    assert.equal(Resources.fileDigestPrefix, "file:");
    assert.equal(Resources.changesDigestBytes, 1024 * 1024 * 1024);
    assert.equal(Resources.changesDigestMilliseconds, 60_000);
    assert.deepEqual(Resources.bufferEncoding, "buffer");
    assert.deepEqual(Resources.identArguments, ["var", "GIT_AUTHOR_IDENT"]);
    assert.equal(Resources.commitCommand, "commit");
    assert.deepEqual(Resources.commitArguments, ["commit", "--quiet", "--cleanup=whitespace"]);
    assert.deepEqual(Resources.identTimePattern, / \d+ [+\-]\d{4}\r?\n?$/v);
    assert.deepEqual(Resources.refusingCommitHooks, ["pre-commit", "prepare-commit-msg", "commit-msg"]);
    assert.equal(Resources.hookRefusedExitCode, 1);
    assert.deepEqual(Resources.commitAbortedPattern, /^Aborting commit/mv);
    assert.deepEqual(Resources.commitHooks, [...Resources.refusingCommitHooks, "post-commit", Resources.postIndexChangeHook, Resources.referenceTransactionHook]);
    assert.deepEqual(Resources.stateLetters, { [FileState.Unmodified]: " ", [FileState.Modified]: "M", [FileState.TypeChanged]: "T", [FileState.Added]: "A", [FileState.Deleted]: "D", [FileState.Renamed]: "R", [FileState.Copied]: "C", [FileState.Untracked]: "?", [FileState.Ignored]: "!" });
    assert.equal(Resources.lineEnd, "\n");
    assert.equal(Resources.indexOutputBytes, 64 * 1024 * 1024);
    assert.deepEqual(Resources.stageFilterKinds, ["clean", "process"]);
    assert.deepEqual(Resources.checkoutFilterKinds, ["smudge", "process"]);
    assert.equal(Resources.configCommand, "config");
    assert.equal(Resources.lsFilesCommand, "ls-files");
    assert.deepEqual(Resources.filterNamesArguments, ["config", "--show-scope", "--name-only", "--get-regexp", "^(filter\\..+\\.(clean|smudge|process)|lfs\\..+)$"]);
    assert.deepEqual(Resources.stageIndexArguments, ["ls-files", "-z", "--stage"]);
    assert.deepEqual(Resources.submoduleRecurseArguments, ["config", "--type=bool", "--get", "submodule.recurse"]);
    assert.equal(Resources.configTrue, "true");
    assert.equal(Resources.configNotFoundExitCode, 1);
    assert.deepEqual(Resources.commitSignsArguments, ["config", "--type=bool", "--get", "commit.gpgsign"]);
    assert.deepEqual(Resources.signingFormatArguments, ["config", "--get", "gpg.format"]);
    assert.deepEqual(["ssh\n".replace(Resources.configValueEnd, ""), "ssh\n\n".replace(Resources.configValueEnd, ""), " ssh ".replace(Resources.configValueEnd, "")], ["ssh", "ssh\n", " ssh "]);
    assert.deepEqual(Resources.signingFormats, new Map([["openpgp", SigningFormat.OpenPgp], ["ssh", SigningFormat.Ssh], ["x509", SigningFormat.X509]]));
    assert.equal(Resources.filterSubmodulesLimit, 256);
    assert.deepEqual(Resources.repositoryConfigScopes, new Set(["local", "worktree"]));
    assert.deepEqual(Resources.personConfigScopes, new Set(["global", "system"]));
    assert.equal(Resources.gitlinkPrefix, "160000 ");
    assert.equal(Resources.gitEntry, ".git");
    assert.equal(Resources.tab, "\t");
    assert.equal(Resources.filterPrefix, "filter.");
    assert.equal(Resources.keySeparator, ".");
    assert.equal(Resources.assignment, "=");
    assert.equal(Resources.wordSeparator, " ");
    assert.equal(Resources.worktreeAttribute, "worktree");
    assert.equal(Resources.headAttribute, "HEAD");
    assert.equal(Resources.branchAttribute, "branch");
    assert.equal(Resources.lockedAttribute, "locked");
    assert.equal(Resources.prunableAttribute, "prunable");
    assert.equal(Resources.switchCommand, "switch");
    assert.deepEqual(Resources.overwrittenByCheckoutPattern, /would be overwritten by checkout:\n((?:\t[^\n]*\n)+)/v);
    assert.deepEqual(Resources.checkedOutPattern, /is already (?:used by worktree|checked out) at/v);
    assert.deepEqual(Resources.indexLockedPattern, /^fatal: Unable to create '[^\n]*[\\\/]index\.lock': File exists\./mv);
    assert.equal(Resources.crlf, "\r\n");
    assert.equal(Resources.diffFileBytes, 1024 * 1024);
    assert.equal(Resources.diffTotalBytes, 4 * 1024 * 1024);
    assert.equal(Resources.diffSeparatorBytes, 1);
    assert.equal(Resources.untrackedFilesLimit, 1_000);
    assert.equal(Resources.slashByte, 0x2f);
    assert.equal(Resources.nullDevice, "/dev/null");
    assert.equal(Resources.diffCommand, "diff");
    assert.equal(Resources.differentExitCode, 1);
    assert.equal(Resources.cachedOption, "--cached");
    assert.deepEqual(Resources.diffSettings, ["-c", "core.quotePath=true", "-c", "diff.suppressBlankEmpty=false", "-c", "diff.autoRefreshIndex=true"]);
    assert.deepEqual(Resources.diffFormatOptions, ["-z", "--raw", "--patch", "--no-abbrev", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--unified=3", "--ignore-submodules=none", "--submodule=short"]);
    assert.deepEqual(Resources.trackedDiffArguments, [...Resources.diffSettings, "--literal-pathspecs", "diff", ...Resources.diffFormatOptions, "--find-renames", "--no-relative"]);
    assert.deepEqual(Resources.untrackedDiffArguments, [...Resources.diffSettings, "diff", "--no-index", ...Resources.diffFormatOptions]);
    assert.deepEqual(Resources.untrackedListArguments, ["--literal-pathspecs", "ls-files", "-z", "--others", "--exclude-standard"]);
    assert.deepEqual(Resources.remoteConfigArguments, ["config", "-z", "--get-regexp", "^(remote\\..+\\.(push)?url|branch\\..+\\.remote|url\\..+\\.(push)?insteadof)$"]);
    assert.equal(Resources.remoteKeyPrefix, "remote.");
    assert.equal(Resources.urlKeySuffix, ".url");
    assert.equal(Resources.lineEndByte, 0x0a);
    assert.equal(Resources.colonByte, 0x3a);
    assert.equal(Resources.backslashByte, 0x5c);
    assert.equal(Resources.deleteByte, 0x7f);
    assert.equal(Resources.combinedEntryPrefix, "::");
    assert.deepEqual(Resources.rawEntryPattern, /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])(\d*)$/v);
    assert.deepEqual(Resources.combinedEntryPattern, /^::(\d{6}) \d{6} (\d{6}) /v);
    assert.deepEqual(Resources.hunkPattern, /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/sv);
    assert.deepEqual(Resources.subprojectPattern, /^Subproject commit ([0-9a-f]+)(?:-dirty)?$/v);
    assert.deepEqual(Resources.diffChanges, new Map([["A", FileChange.Added], ["C", FileChange.Copied], ["D", FileChange.Deleted], ["M", FileChange.Modified], ["R", FileChange.Renamed], ["T", FileChange.TypeChanged], ["U", FileChange.Conflict]]));
    assert.deepEqual(Resources.lineKindBytes, new Map([[0x20, LineKind.Context], [0x2b, LineKind.Added], [0x2d, LineKind.Removed], [0x5c, LineKind.NoNewlineAtEnd]]));
    assert.deepEqual(Resources.cEscapes, new Map([[0x07, "a"], [0x08, "b"], [0x09, "t"], [0x0a, "n"], [0x0b, "v"], [0x0c, "f"], [0x0d, "r"], [0x22, "\""], [0x5c, "\\"]]));
    assert.equal(Resources.noMode, "000000");
    assert.equal(Resources.submoduleMode, "160000");
    assert.equal(Resources.diffHeader, "diff --git ");
    assert.equal(Resources.unmergedHeader, "* Unmerged path ");
    assert.deepEqual(Resources.combinedDiffHeaders, ["diff --cc ", "diff --combined "]);
    assert.equal(Resources.binaryFilesPrefix, "Binary files ");
    assert.equal(Resources.oldPathPrefix, "a/");
    assert.equal(Resources.newPathPrefix, "b/");
    assert.equal(Resources.defaultHunkCount, "1");
    assert.equal(Resources.unknownEntryPart, "an entry it can't read");
    assert.equal(Resources.unknownChangePart, "an unknown kind of change");
    assert.equal(Resources.incompleteEntryPart, "an incomplete entry");
    assert.equal(Resources.missingPatchPart, "a file without its patch");
    assert.equal(Resources.shortHunkPart, "a hunk shorter than its header says");
    assert.equal(Resources.unknownLinePart, "a hunk line it can't read");
    assert.equal(Resources.refusedValuesPart, "values the diff model refuses");
    assert.deepEqual(Resources.indexHooks, [Resources.postIndexChangeHook]);
    assert.deepEqual(Resources.stagedEntriesArguments, ["diff-index", "--cached", "--raw", "-z", "--no-abbrev", "--no-renames", "--ignore-submodules=none", "--ita-visible-in-index", "HEAD"]);
    assert.deepEqual(Resources.stagedEntryPattern, /:(\d{6}) \d{6} ([0-9a-f]+) [0-9a-f]+ [A-Z]\0([^\0]+)\0/gv);
    assert.equal(Resources.stagedEntriesPart, "a list of staged changes");
    assert.deepEqual([Resources.diffIndexCommand, Resources.updateIndexCommand], ["diff-index", "update-index"]);
    assert.deepEqual(Resources.trailingSeparatorPattern, /\/$/v);
    assert.deepEqual(Resources.unstageArguments, ["update-index", "-z", "--index-info"]);
    assert.deepEqual(Resources.unstageFirstArguments, ["update-index", "--force-remove", "-z", "--stdin"]);
    assert.deepEqual(Resources.stageArguments, ["update-index", "--add", "--remove", "--verbose", "-z", "--stdin"]);
    assert.deepEqual(Resources.stageBeyondLinkArguments, ["update-index", "--force-remove", "--verbose", "-z", "--stdin"]);
    assert.equal(Resources.addCommand, "add");
    assert.deepEqual(Resources.createBranchArguments, ["switch", "--no-track", "--create"]);
    assert.deepEqual(Resources.remoteBranchArguments, ["for-each-ref", "--count=1", "--format=%(refname)"]);
    assert.equal(Resources.pushCommand, "push");
    assert.equal(Resources.shownCommitsLimit, 100);
    assert.deepEqual(Resources.pushLogArguments, ["log", "-z", "--no-color", "--no-show-signature", "--no-notes", "--encoding=UTF-8", "--format=%h%x00%s", "--max-count=100"]);
    assert.deepEqual(Resources.lineEndPattern, /\r?\n$/v);
    assert.deepEqual(Resources.rejectedPattern, /^!/mv);
    assert.deepEqual(Resources.hostKeyFailedPattern, /Host key verification failed/v);
    assert.deepEqual(Resources.keyRefusedPattern, /Permission denied \(publickey/v);
    assert.deepEqual(Resources.credentialsPattern, /terminal prompts disabled|could not read (?:Username|Password)/v);
    assert.deepEqual(Resources.pushHooks, ["pre-push", Resources.referenceTransactionHook]);
    assert.deepEqual(Resources.pushUrlArguments, ["remote", "get-url", "--push", "--"]);
    assert.deepEqual(Resources.pushUrlsArguments, ["remote", "get-url", "--push", "--all", "--"]);
    assert.deepEqual(Resources.remoteUrlArguments, ["remote", "get-url", "--all", "--"]);
    assert.deepEqual(Resources.countCommitsArguments, ["rev-list", "--count", "HEAD"]);
    assert.deepEqual(Resources.pushOptions, ["push", "--porcelain", "--no-follow-tags", "--recurse-submodules=no"]);
    assert.deepEqual(Resources.setConfigArguments, ["config", "--"]);
    assert.deepEqual(Resources.defaultBranchArguments, ["symbolic-ref", "--quiet", "--short"]);
    assert.deepEqual(Resources.pullHooks, ["post-merge", Resources.postIndexChangeHook, Resources.referenceTransactionHook]);
    assert.equal(Resources.pullCommand, "pull");
    assert.deepEqual(Resources.pullArguments, ["pull", "--ff-only", "--no-rebase", "--no-autostash", "--quiet"]);
    assert.deepEqual(Resources.aheadBehindArguments, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]);
    assert.deepEqual(Resources.aheadBehindPattern, /^(?<ahead>\d+)\s+(?<behind>\d+)\s*$/v);
    assert.equal(Resources.aheadGroup, "ahead");
    assert.equal(Resources.behindGroup, "behind");
    assert.deepEqual(Resources.overwrittenByMergePattern, /would be overwritten by merge:\n(?<files>(?:\t[^\n]*\n)+)/v);
    assert.equal(Resources.filesGroup, "files");
    assert.equal(Resources.numstatCommand, "diff --numstat");
    assert.deepEqual(Resources.numstatArguments, ["diff", "--numstat", "-z", "--no-color", "--no-ext-diff", "--no-textconv", "--no-relative", "--ignore-submodules=none"]);
    assert.equal(Resources.findRenamesOption, "--find-renames");
    assert.equal(Resources.noRenamesOption, "--no-renames");
    assert.equal(Resources.binaryCount, "-");
    assert.deepEqual(Resources.countPattern, /^\d+$/v);
    assert.equal(Resources.lineCountFileBytes, 1024 * 1024);
    assert.equal(Resources.lineCountTotalBytes, 32 * 1024 * 1024);
    assert.deepEqual(Resources.missingFileCodes, ["ENOENT", "ENOTDIR"]);
    assert.deepEqual([Resources.formatStashBaseArguments("abc"), Resources.formatStashParentsArguments("abc"), Resources.formatStashUntrackedArguments("abc")],
      [["rev-parse", "--verify", "--quiet", "abc^1"], ["rev-list", "--parents", "--max-count=1", "abc"], ["ls-tree", "-r", "--name-only", "-z", "abc^3"]]);
    assert.deepEqual(Resources.unwritableFileCodes, ["EACCES", "EPERM", "EROFS", "ENOENT"]);
    assert.deepEqual(Resources.fullDiskCodes, ["ENOSPC", "EDQUOT"]);
    assert.deepEqual(Resources.unsavableFileCodes, ["ENOENT", "ENOTDIR", "ELOOP", "EISDIR"]);
    assert.equal(Resources.lineDiffEdits, 500);
    assert.deepEqual(["a\r\nb\nc".split(Resources.lineEnds), ["a\n", "a\r\n"].map(t => t.replace(Resources.loneLineFeedEnd, "!"))], [["a\r\n", "b\n", "c"], ["a!", "a\r\n"]]);
    assert.deepEqual(Resources.rebaseFolders, ["rebase-merge", "rebase-apply"]);
    assert.equal(Resources.headNameFile, "head-name");
    assert.equal(Resources.mergeMessageFile, "MERGE_MSG");
    assert.deepEqual(Resources.operationHeads, [new OperationHead("MERGE_HEAD", OperationKind.Merge), new OperationHead("CHERRY_PICK_HEAD", OperationKind.CherryPick),
      new OperationHead("REVERT_HEAD", OperationKind.Revert)]);
    assert.deepEqual(Resources.logArguments, ["log", "-z", "--no-color", "--no-show-signature", "--no-notes", "--encoding=UTF-8", "--format=%H%x00%P%x00%an%x00%aI%x00%at%x00%s"]);
    assert.equal(Resources.logCommand, "log");
    assert.equal(Resources.logFieldCount, 6);
    assert.deepEqual([Resources.offsetDatePattern, Resources.epochSecondsPattern, Resources.millisecondsPerSecond],
      [/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+\-]\d{2}:\d{2}$/v, /^\d{1,11}$/v, 1000]);
    assert.equal(Resources.revisionMissingExitCode, 1);
    assert.deepEqual(Resources.controlPattern, /\p{Cc}/gv);
    assert.equal(Resources.replacementCharacter, "\u{fffd}");
    assert.equal(Resources.lineLimit, 1000);
    assert.equal(Resources.highSurrogateStart, 0xd800);
    assert.equal(Resources.highSurrogateEnd, 0xdbff);
    assert.equal(Resources.statusCommand, "status");
    assert.deepEqual(Resources.statusArguments, ["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all", "--ignore-submodules=none", "--renames"]);
    assert.deepEqual(Resources.versionArguments, ["version"]);
    assert.deepEqual(Resources.versionPattern, /^git version (\d+)\.(\d+)/v);
    assert.deepEqual(Resources.reportedVersionPattern, /^git version (\d{1,4}\.\d{1,4}(?:\.[0-9A-Za-z]{1,16}){0,4})(?:\s|$)/v);
    assert.deepEqual(Resources.oldestGitVersion, new GitVersion(2, 39));
    assert.equal(Resources.indexFile, "index");
    assert.equal(Resources.missingFingerprint, "\0missing");
    assert.equal(Resources.statusHeader, "#");
    assert.equal(Resources.oidHeader, "branch.oid");
    assert.equal(Resources.headHeader, "branch.head");
    assert.equal(Resources.upstreamHeader, "branch.upstream");
    assert.equal(Resources.aheadBehindHeader, "branch.ab");
    assert.equal(Resources.initialHead, "(initial)");
    assert.equal(Resources.detachedHead, "(detached)");
    assert.deepEqual(Resources.objectIdPattern, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/v);
    assert.deepEqual(Resources.aheadBehindValuePattern, /^\+(\d+) -(\d+)$/v);
    assert.equal(Resources.unmergedEntryKind, "u");
    assert.equal(Resources.untrackedEntryKind, "?");
    assert.equal(Resources.ignoredEntryKind, "!");
    assert.deepEqual(Resources.statusStates, new Map([[".", FileState.Unmodified], ["M", FileState.Modified], ["T", FileState.TypeChanged], ["A", FileState.Added], ["D", FileState.Deleted], ["R", FileState.Renamed], ["C", FileState.Copied]]));
    assert.deepEqual(Resources.conflictKinds, new Map([["DD", ConflictKind.BothDeleted], ["AU", ConflictKind.AddedByUs], ["UD", ConflictKind.DeletedByThem], ["UA", ConflictKind.AddedByThem], ["DU", ConflictKind.DeletedByUs], ["AA", ConflictKind.BothAdded], ["UU", ConflictKind.BothModified]]));
    assert.equal(Resources.notSubmodule, "N...");
    assert.deepEqual(Resources.submodulePattern, /^S([C.])([M.])([U.])$/v);
    assert.equal(Resources.submoduleCommitChanged, "C");
    assert.equal(Resources.submoduleModified, "M");
    assert.equal(Resources.submoduleUntracked, "U");
    assert.equal(Resources.unknownKindPart, "an entry of an unknown kind");
    assert.equal(Resources.unknownStatePart, "an unknown file state");
    assert.equal(Resources.unknownConflictPart, "an unknown conflict");
    assert.equal(Resources.unknownSubmodulePart, "an unknown submodule state");
    assert.equal(Resources.missingOriginalPart, "a rename without its original path");
    assert.equal(Resources.aheadBehindCountsPart, "ahead and behind counts");
    assert.equal(Resources.statusRefusedValuesPart, "values the status model refuses");
    assert.deepEqual(Resources.scpUserinfoPattern, /(?<=^|[\s'"<\(])[^\/\s@:'"<\(]+@(?=[A-Za-z0-9.\-\[\]]+:)/gmv);
    assert.equal(Resources.errorsOutputBytes, 64 * 1024);
    assert.equal(Resources.gitFatalExitCode, 128);
    assert.equal(Resources.permissionTitleLimit, 200);
    assert.equal(Resources.permissionSubjectLimit, 1024);
    assert.equal(Resources.permissionDetailsBytes, 80 * 1024);
    assert.equal(Resources.permissionDetailCountLimit, 64);
    assert.equal(Resources.ellipsis, "…");
    assert.equal(Resources.listSeparator, ", ");
    assert.deepEqual(Resources.repositoryArguments, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"]);
    assert.equal(Resources.repositoryLineCount, 4);
    assert.deepEqual(Resources.sshSchemes, ["ssh:", "git+ssh:", "ssh+git:"]);
    assert.deepEqual(Resources.httpSchemes, ["https:", "http:"]);
    assert.equal(Resources.fileScheme, "file:");
    assert.deepEqual(Resources.urlSchemePattern, /^[A-Za-z][A-Za-z0-9+.\-]*:\/\//v);
    assert.deepEqual(Resources.scpPattern, /^(?:[^@\/:]+@)?([^@\/:]+):(?!\/\/)(.+)$/v);
    assert.deepEqual(Resources.drivePattern, /^[A-Za-z]:[\\\/]/v);
    assert.deepEqual(Resources.refusedHostPattern, /[@:\/?#\s]/v);
    assert.deepEqual(Resources.refusedPathPattern, /:\/\/|[@?#]/v);
    assert.deepEqual(Resources.refusedSegmentPattern, /^(?:\.|%2e){0,2}$/iv);
    assert.deepEqual(Resources.pathSegmentPattern, /[\\\/]/v);
    assert.equal(Resources.gitExtension, ".git");
    assert.deepEqual(Resources.edgeSlashesPattern, /^\/+|\/+$/gv);
    assert.equal(Resources.pathBatchBytes, 24_000);
    assert.equal(Resources.pathQuotingCost, 3);
    assert.deepEqual(Resources.programEnvironment, { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", GCM_INTERACTIVE: "never", GIT_PAGER: "cat" });
    assert.deepEqual(Resources.readEnvironment, { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", GCM_INTERACTIVE: "never", GIT_PAGER: "cat", GIT_LITERAL_PATHSPECS: "1", GIT_NO_LAZY_FETCH: "1",
      GIT_ALLOW_PROTOCOL: "none" });
    assert.equal(Resources.contentMissing,
      "This content isn't on your computer yet, since the repository was cloned without all of it. Git loads it when you check out a commit that has it.");
    assert.equal(Resources.literalPathMagic, ":(literal)");
    assert.deepEqual(Resources.inheritedEnvironment, ["HOME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME", "SSH_AUTH_SOCK", "DBUS_SESSION_BUS_ADDRESS", "GH_CONFIG_DIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"]);
    assert.equal(Resources.gitProgram, "git");
    assert.equal(Resources.ghProgram, "gh");
    assert.deepEqual(Resources.gitPlatformOptions.win32, ["-c", "core.fscache=true"]);
    assert.ok(Object.entries(Resources.gitPlatformOptions).every(([platform, options]) => platform === "win32" || options.length === 0));
    assert.deepEqual(Resources.gitWriteOptions, ["-c", "core.fsmonitor=false"]);
    assert.deepEqual(Resources.fileCacheArguments, ["config", "--type=bool", "--get", "core.fscache"]);
    assert.equal(Resources.configFalse, "false");
    assert.deepEqual(Resources.gitReadOptions, [...Resources.gitWriteOptions, "-c", "log.showSignature=false", "--no-optional-locks"]);
    assert.equal(Resources.utf8Label, "utf-8");
    assert.equal(Resources.workingFolderName, "working folder");
    assert.equal(Resources.gitFolderName, "git folder");
    assert.equal(Resources.commonGitFolderName, "common git folder");
    assert.equal(Resources.endOfOptions, "--end-of-options");
    assert.equal(Resources.endOfRevisions, "--");
    assert.equal(Resources.objectType, "object");
    assert.equal(Resources.arrayType, "array");
    assert.equal(Resources.stringType, "string");
    assert.equal(Resources.booleanType, "boolean");
    assert.equal(Resources.integerType, "integer");
  });

  test("format the module's canonical values with runtime values", () => {
    assert.equal(Resources.formatFilterSubmodulesTooMany(256), "The repository has more than 256 checked-out submodules, more than the module checks for filters, so it stops.");
    assert.equal(Resources.formatGitCommand(["worktree", "add", "--lock"]), "worktree add");
    assert.equal(Resources.formatBranchRef("main"), "refs/heads/main");
    assert.deepEqual([Resources.formatHookName("post-merge", null), Resources.formatHookName("post-merge", "library/inner")], ["post-merge", "post-merge (library/inner)"]);
    assert.equal(Resources.formatMessageOption("Fix it"), "--message=Fix it");
    assert.equal(Resources.formatStagedLine("M", "a.txt"), "M a.txt");
    assert.equal(Resources.formatRenamedLine("R", "a.txt", "b.txt"), "R a.txt → b.txt");
    assert.deepEqual(Resources.formatFilterOverrides("lfs"), ["-c", "filter.lfs.clean=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false"]);
    assert.equal(Resources.formatBranchRemoteKey("main"), "branch.main.remote");
    assert.equal(Resources.formatBranchMergeKey("main"), "branch.main.merge");
    assert.equal(Resources.formatQuoted("a\\tb"), "\"a\\tb\"");
    assert.equal(Resources.formatEscape("t"), "\\t");
    assert.equal(Resources.formatOctalEscape(0x01), "\\001");
    assert.equal(Resources.formatOctalEscape(0xe9), "\\351");
    assert.equal(Resources.formatRemoteBranchGlob("topic"), "refs/remotes/*/topic");
    assert.equal(Resources.formatMaxCount(20), "--max-count=20");
    assert.equal(Resources.formatRemoteLine("origin", "https://github.com/a/b.git"), "origin https://github.com/a/b.git");
    assert.equal(Resources.formatRefspec("1f2e", "main"), "1f2e:refs/heads/main");
    assert.equal(Resources.formatRemotePrefix("origin"), "origin/");
    assert.deepEqual(Resources.formatNotOnRemote("origin"), ["--not", "--remotes=origin"]);
    assert.equal(Resources.formatExcludedRemoteRef("origin/main"), "^refs/remotes/origin/main");
    assert.equal(Resources.formatRemoteHeadRef("origin"), "refs/remotes/origin/HEAD");
    assert.deepEqual(Resources.formatMergedBranchesArguments("refs/remotes/origin/HEAD"), ["for-each-ref", "--format=%(refname)%00",
      "--merged=refs/remotes/origin/HEAD", "refs/heads"]);
    assert.equal(Resources.formatCommitLine("1f2e", "Fix it"), "1f2e Fix it");
    assert.equal(Resources.formatFingerprint(12n, 3n, 4n, 33188n), "\x0012:3:4:33188");
    assert.equal(Resources.formatBindingResource("git.folder"), "binding:git.folder");
    assert.equal(Resources.formatSourceId("git", "repository"), "git:repository");
    assert.equal(Resources.formatFailureId("git", "indexLocked"), "git.indexLocked");
    assert.equal(Resources.formatFolderPrefix("/r", "/"), "/r/");
    assert.equal(Resources.formatPeeledCommit("main"), "main^{commit}");
    assert.equal(Resources.formatLowerFirst("IndexLocked"), "indexLocked");
    assert.equal(Resources.formatEllipsized("abcdef", 3), "abc…");
  });

  test("format the journal's undo: the ref lines a request shows, the update-ref commands, the reset options and the lease", () => {
    const a = "0123456789abcdef0123456789abcdef01234567";
    const b = "89abcdef0123456789abcdef0123456789abcdef";

    assert.equal(Resources.formatRefMoveLine("refs/heads/main", a, b), "refs/heads/main 0123456 to 89abcde");
    assert.equal(Resources.formatRefMoveLine("refs/heads/new", null, b), "refs/heads/new none to 89abcde");
    assert.equal(Resources.formatRefMoveLine("refs/tags/old", a, null), "refs/tags/old 0123456 to none");
    assert.equal(Resources.formatCreateRefCommand("refs/tags/old", a), `create refs/tags/old ${a}
`);
    assert.equal(Resources.formatDeleteRefCommand("refs/heads/new", b), `delete refs/heads/new ${b}
`);
    assert.equal(Resources.formatUpdateRefCommand("HEAD", a, b), `update HEAD ${a} ${b}
`);
    assert.deepEqual([UndoMode.Refs, UndoMode.Mixed, UndoMode.Keep].map(t => Resources.resetOptionOf(t)), ["--soft", "--mixed", "--keep"]);
    assert.equal(Resources.formatLeaseOption("main", a), `--force-with-lease=refs/heads/main:${a}`);
    assert.equal(Resources.formatForcePushTitle(2, "origin", "main"), "Force push 2 commits to origin/main");
  });

  test("hold and format the conflict screen's texts, git arguments and choices", () => {
    assert.equal(Resources.conflictGone, "That file is no longer in conflict, so there is nothing to read or resolve. Read the status again.");
    assert.equal(Resources.resolutionNotOffered, "That choice isn't offered for this kind of conflict. Nothing changed.");
    assert.equal(Resources.resolutionMarkersLeft, "The resolved text still has conflict marker lines. Resolve every conflict first. Nothing changed.");
    assert.equal(Resources.noOperation, "No merge, rebase, cherry-pick or revert is in progress, so there is nothing to continue, skip or abort.");
    assert.equal(Resources.fileOutsideRepository, "The file's folder leads outside the repository, so the module doesn't write it. Nothing changed.");
    assert.deepEqual([Resources.fileInGitFolder, Resources.fileNotSavable, Resources.fileChanged], [
      "The file is in the repository's git folder, so the module doesn't write it. Nothing changed.",
      "The file is gone or isn't a regular file, so the module doesn't save it. Nothing changed.",
      "The file changed on disk since it was opened; reload it to see the change. Nothing was saved."
    ]);
    assert.deepEqual([Resources.byteOrderMark, Resources.carriageReturnLineFeed, Resources.lineFeed, Resources.fileTextBytes], [String.fromCharCode(0xfeff), "\r\n", "\n",
      4 * 1024 * 1024]);
    assert.deepEqual([Resources.indexEntryArguments, Resources.headEntryArguments, Resources.lsTreeCommand],
      [["--literal-pathspecs", "ls-files", "-z", "--stage"], ["ls-tree", "-z", "HEAD"], "ls-tree"]);
    assert.deepEqual(Resources.indexEntryPattern.exec("100644 0123456789012345678901234567890123456789 0\ta b.txt")?.slice(1), ["100644", "0123456789012345678901234567890123456789", "a b.txt"]);
    assert.equal(Resources.indexEntryPattern.test("100644 0123456789012345678901234567890123456789 2\ta.txt"), false);
    assert.deepEqual(Resources.headEntryPattern.exec("160000 commit 0123456789012345678901234567890123456789\tsub")?.slice(1), ["160000", "0123456789012345678901234567890123456789", "sub"]);
    assert.equal(Resources.writeWorks[GitNames.saveFileMethod], "Saving a file in");
    assert.deepEqual(Resources.rerereSettings, ["-c", "rerere.enabled=true"]);
    assert.deepEqual(Resources.acceptEditorSettings, ["-c", "core.editor=true"]);
    assert.deepEqual(Resources.unmergedArguments, ["--literal-pathspecs", "ls-files", "-z", "--stage", "--unmerged"]);
    assert.deepEqual(Resources.mergeFileArguments, ["merge-file", "-p", "--zdiff3"]);
    assert.deepEqual([Resources.mergeAlgorithmVersion, Resources.mergeAlgorithmSettingVersion], [new GitVersion(2, 44), new GitVersion(2, 50)]);
    assert.deepEqual([Resources.mergeAlgorithmArguments, Resources.formatMergeAlgorithm(Resources.mergeAlgorithm)], [["config", "--get", "diff.algorithm"], "--diff-algorithm=histogram"]);
    assert.deepEqual(Resources.markerCheckArguments, ["diff", "--check", "--no-color", "--no-ext-diff"]);
    assert.deepEqual([Resources.conflictTextBytes, Resources.mergedTextBytes, Resources.binaryProbeBytes], [4 * 1024 * 1024, 16 * 1024 * 1024, 8000]);
    assert.deepEqual([...Resources.stageKinds], [["123", ConflictKind.BothModified], ["23", ConflictKind.BothAdded], ["1", ConflictKind.BothDeleted],
      ["2", ConflictKind.AddedByUs], ["3", ConflictKind.AddedByThem], ["13", ConflictKind.DeletedByUs], ["12", ConflictKind.DeletedByThem]]);
    assert.deepEqual(Resources.offeredResolutions[ConflictKind.BothDeleted], ["Delete"]);
    assert.deepEqual(Resources.offeredResolutions[ConflictKind.DeletedByUs], ["Theirs", "Delete"]);
    assert.deepEqual(Resources.operationCommands, { [OperationKind.Merge]: "merge", [OperationKind.CherryPick]: "cherry-pick", [OperationKind.Revert]: "revert",
      [OperationKind.Rebase]: "rebase" });
    assert.ok(Resources.unmergedRecordPattern.test("100644 0123456789012345678901234567890123456789 2\ta b.txt"));
    assert.equal(Resources.formatPointsAt("abc"), "--points-at=abc");
    assert.deepEqual([Resources.formatOntoLabel("main"), Resources.formatYourCommitLabel("abc1234"), Resources.formatPickedLabel("abc1234"),
      Resources.formatRevertedLabel("abc1234")], ["onto main", "your commit abc1234", "commit abc1234", "revert of abc1234"]);
    assert.deepEqual([Resources.formatResolveTitle("a.txt", "deleting it"), Resources.formatContinueTitle("rebase"), Resources.formatAbortTitle("merge"),
      Resources.formatSkipTitle("revert")], ["Resolve a.txt with deleting it", "Continue the rebase", "Abort the merge", "Skip this commit of the revert"]);
  });

  test("name up to five of the files an undo put back and count the others", () => {
    const text = (count: number): string => Resources.formatPutBack(["a", "b", "c", "d", "e", "f", "g"].slice(0, count));

    assert.deepEqual([text(2), text(6), text(7)], ["Put back as before the stash was applied: a, b. Staged changes were left as they are.",
      "Put back as before the stash was applied: a, b, c, d, e and 1 other. Staged changes were left as they are.",
      "Put back as before the stash was applied: a, b, c, d, e and 2 others. Staged changes were left as they are."]);
  });
});
