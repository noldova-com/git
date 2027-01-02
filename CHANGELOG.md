# Changelog

**Scope:** What each published version of Git's packages holds, newest first.

Each version's section is written by the pull request that changes the version, from the pull requests merged since the previous version; other pull requests don't edit this file.

## 0.0.97

- When git fails, a notification or a view now says in one sentence what didn't work, such as "The push failed." **Show details** beside it opens the command log at that command, with git's own message. It is left out when git printed nothing to show (#1160).
- The command log unfolds git's message under a failed command and shows a failed clone too. It keeps up to 16,000 characters for each, in memory only. Names, passwords and tokens in addresses and known forms of tokens are taken out first, but a message can still hold something sensitive that a hook or a server printed. No agent tool reads it (#1160).
- Merge, Switch, New branch, Pull, Push and Force push now act only on what was shown when they were chosen: the repository, its branch and commit and, for a remote, its branch there and its address. Every write looks at what it relies on once more right before git starts. When that changed or can't be read, it doesn't start and says what changed (#1133).
- Pull, Push all and New branch in several repositories skip one that changed since its row was shown and name it with the reason; the others go on. The question of Push all names every address each push goes to (#1133).
- A merge, rebase, cherry-pick or revert that fails is no longer aborted by the module. It stays as git left it, to continue or abort (#1133).
- An action whose undo puts branches back, such as a switch or a commit, offers no undo when another local branch changed while it ran, and neither does a stash that isn't surely the one it made. An undo of a switch goes back to a branch only while that branch is at the same commit as before the switch (#1133).
- Stage, Unstage and Commit go on when another file in the folder was saved after the list was shown, where they were refused before. Stage all and a folder's Stage take only the files the list showed, and every counted file when the list was cut. When Stage or Unstage is refused because the repository changed, a notification says so (#1157).
- Every window now shows the account in use once another one is picked for a repository. When one of several accounts signs out, a run, a pull request, work items and the pull request lists read with it leave at once and are read again with the accounts that are left (#1165, #1167).
- When GitHub or Azure DevOps doesn't answer a change, the message now says that it may have gone through and to refresh before trying again. Pull's tooltip and the permission requests speak of hooks that may run (#1148).
- `@noldova/git.protocol` has the new `GitSeenRepository`, which says what was shown when an action was chosen. It is the optional `seen` in `GitPickParams`, `GitPullParams`, `GitPushParams` and `GitBranchParams`. Also new and optional are `commit` and `remoteBranch` in `GitBranchParams`, `commit` in `GitBranchRenameParams`, `commit` and `object` in `GitTagParams`, `object` in `GitTag`, `remoteTips` in `GitBranches`, `destination` in `GitForcePushParams`, `repository` in `GitStatus`, `location` in `GitRemote` and `places` in `GitPushDestination`. Each comes last in its constructor, and a call without them works as before (#1133).
- `@noldova/git.protocol` also has the new `GitCommandOutput`, `GitCommandOutputParams`, `GitNames.commandOutputMethod` and `GitFailure.readFailedMessage`, and the optional `commandId` in `GitFailure` and `hasOutput` in `GitCommand`, last in their constructors (#1160).
- The modules need Noldova Desktop 0.0.102 or newer, below 0.1.0 (#1159). `@noldova/git` uses `@noldova/checkpoints.protocol` 0.0.34 (#1168), and the window parts use `@noldova/ui.components.angular` 0.0.147 (#1150).

## 0.0.96

- Stage and Unstage in a diff, for one change or for all changes in the file, now finish in the diff's own repository, also when the view shows another one by then. Before, they did nothing then, and a warning said so. Typed text is saved first. When a save or a stage fails after the view left, a notification names the repository (#1132).
- A diff now reads, saves, stages and unstages only in the repository its file was read in. When another repository is in that folder by then, the call is refused. Stage and Unstage all changes in this file are also refused when the file no longer has the text that was shown, or is in conflict. For a file whose name isn't UTF-8 they write nothing and say to use the file's row instead (#1132).
- `@noldova/git.protocol` has new optional parameters, last in the constructors: `repository` in `GitFileTexts`, `GitFileTextsParams`, `GitSaveFileParams`, `GitChangeParams` and `GitPathsParams`; `shown`, a new `GitShownFile`, in `GitPathsParams`; and `stagedMissing` in `GitFileTexts`, which says that the index has no entry for the path. A call without them works as before (#1132).
- `@noldova/git` uses `@noldova/checkpoints.protocol` 0.0.33 (#1142).

## 0.0.95

- When the files changed while the Discard question was open, nothing is discarded and, if files are left to discard, the question can come again with the new list. Discard now also looks at each file again right before it changes it: one that changed since Discard began stays as it is and is named, and the rest is discarded. When something already stands where a file or folder has to go back, Discard changes nothing and names what is in the way; something that comes there later keeps only that file from going back. Stash refuses in that case too, and when more files changed than the list could hold (#1122).
- When a checkpoint was taken before it, a discard that stopped part-way can be undone for the steps that had finished (#1122).
- In the conflicts view, a file that was partly solved by hand now opens as it is on disk. Before, the view started again from Git's merge, so Mark resolved could write over that work. When each conflict left in the file still has all its markers, a note says that this is the file from the disk. A choice is refused when the file, or its entry in the index, changed after it was shown, and the view reads it again (#1123).
- A conflicted file that can't be read as text offers only whole sides. Mark resolved is off while the text has a conflict marker left, and the result's heading names its line. When the view can't be read again, it says why, keeps what was typed and offers Try again (#1123).
- When a save in the diff fails, the typed text and Undo stay, also when the status is read again. Try again saves it, and staging tries the save again first. When the save was refused because the file changed on disk, the typed text stays too, but only Reload is offered, and it replaces that text with the file from the disk, so copy out first what you want to keep. Closing the tab or quitting asks before unsaved text is dropped (#1128).
- A save in the diff keeps the line ending of each unchanged line, also in a file that mixes them. Changed and new lines take the ending most of the file has. A save that would make the file larger than 4 MiB is refused before anything is written (#1127).
- `git-github.readPullRequestBatch` says for each pull request whether the signed-in account can merge it, in `mergeState`, and how many reviews are still asked for, in `reviewsAsked`. `@noldova/git.hosting.protocol` has the new `PullRequestMergeState`, and `BranchPullRequest` has both as optional parameters, last in its constructor (#1130).
- `IGitHubRepositoryEvents` has the new method `waitForSignInsAsync`, which ends once the GitHub sign-ins kept on the computer have been read or failed. A module that implements the interface itself needs it too (#1126).
- `GitConflict` in `@noldova/git.protocol` has the new optional `edited`, last in its constructor. It is true for a file changed by hand that still has conflicts, each with all its markers, so that both sides can be read from it. A file with an unpaired marker also keeps its text from the disk, but `edited` is false, and one with no marker left is `reused`, as before (#1123).
- The modules need Noldova Desktop 0.0.100 or newer, below 0.1.0 (#1125). `@noldova/git` uses `@noldova/checkpoints.protocol` 0.0.32 (#1136).

## 0.0.94

- `git-github.repositoryEvents` now counts commit statuses too, which some services set on a commit in place of a check run. A pull request has passed only once all its check runs and all its commit statuses have ended well. It has failed as soon as all its check runs have ended and one of them or a status failed, also while another status is pending, such as one that waits for an approval (#1108).
- Each result of a commit now comes once, and again only when a check run ran again or when the result no longer stood in between, such as a pass after a failure. What had ended before the first read isn't answered, also when a service sets its status again later. In two rare cases an old result can still come once: when 500 results are already kept, and when the status is set again before the read that first looks at that commit (#1108).
- With many open pull requests, each read of checks gets through fewer of them than before, about half as many, since it asks for two lists a commit; the next read goes on with the others (#1108).
- What a person may do with a pull request now names the GitHub account it is for, and an action can name the account it was shown for. When the repository uses another account by then, nothing is sent and the action is answered as changed. A request that names no account works as before (#1106).
- `@noldova/git.hosting.protocol` has the new optional `accountId` and `accountLogin` in `PullRequestActions`, and `accountId` in `PullRequestActionRequest`, each last in its constructor (#1106).

## 0.0.93

- On Linux, where a file's name can be any bytes, Discard on a file whose name isn't UTF-8 could delete another file that has the shown name. Discard now refuses such a file, on its own, in a folder and in Discard all, and changes nothing. Stage and Unstage take it by its real name, where they failed before (#1097).
- Stage and Unstage change only the chosen files, also where a file and a folder replaced each other, and refuse a choice that would push out a staged file that wasn't chosen. Of 2,500 files in a repository of 100,000, both take under a second, where they took up to 2.6 seconds. Unstaging a single file takes up to 26 ms longer (#1097).
- A path given as text, as by an agent's tool, is refused before anything is written when more than one changed file or folder is shown that way, or when Stage or Unstage can take nothing from it, such as an ignored or unchanged file (#1097).
- The command log shows `git update-index` for Stage and Unstage, in place of `git add` and `git restore` (#1097).
- `GitPathsParams` in `@noldova/git.protocol` has the new optional `pathBytes`, last in its constructor, which names each file by its bytes (#1097).
- In a diff and in a conflict's editor, a double click selects a word and a triple click a line (#1103).
- The window parts use `@noldova/ui.components.angular` 0.0.146 and the code editor's packages 0.0.25 (#1101, #1103).

## 0.0.92

- A file of which Git finds that only the line endings, the byte order mark or the executable bit changed now says which in its row, in place of its line counts, and in its diff. A byte order mark is looked for in up to 1,000 files at a time. From five such files in Changes on, one line above them says how many there are, with Restore, which asks first, and Stage. Staged files don't count for it, nor do files whose name isn't UTF-8 or is shown the same as such a name (#1085).
- Lines that differ only in their line ending aren't counted as changed anymore, and a diff in which no line changed shows no counts in its headers (#1085, #1095).
- `@noldova/git.protocol` has the new `LineEndChange`. `LineCounts` and `GitFileTexts` have `lineEnds` and `byteOrderMark`, and `StatusEntry` has `indexExecutable` and `worktreeExecutable`. The new parameters are optional and come last (#1085).
- `IGitHubRepositoryEvents` has the new method `checkActorsAsync`, which says who of up to 40 people can still write to a repository right now, for the same repository and the same account as before. A module that implements the interface itself needs it too (#1083).
- A read of a repository's events now says why it started over, in `restart`, which repository and account it is about, in `repositoryId` and `accountId`, and for each event the id of its author when GitHub names one, in `actorId`, which for checks is the pull request's author. `isFromFork` says whether a pull request's branch lies in another repository or in one GitHub doesn't name anymore. `@noldova/git.hosting.protocol` has the new `RepositoryEventsRestart`, `ActorsCheckState` and `HostActorsCheck` for this (#1083).
- While a kept GitHub sign-in can't be read, a read of events and `checkActorsAsync` answer only when that sign-in couldn't change which account is used; otherwise they fail with a reason that names it (#1083).
- The window parts use `@noldova/ui.components.angular` 0.0.145 and the code editor's packages 0.0.24 (#1090, #1095).

## 0.0.91

- Discard of a file could change the same file of another repository, and New branch in the Git view could create its branch there, when the view changed to that repository while the question was open. Discard now changes nothing then and says so, and New branch creates the branch in the repository its dialog named (#1078).
- In an app with several folders, the Git view now shows the repository of the page in front, also with another repository's history tab open behind it, so Stage all and Commit no longer go to that history's repository. While the app's folders are still searched and the result can change which repository shows, the view shows none (#1078).
- With more than one repository, the commit card's heading names the one the commit goes to, such as "Commit to beta" (#1078).
- Commit and push finishes in the repository it began in, also once the view shows another one, and pushes only to the address the remote had when it began. If that address changed or can't be read, the commit stays and a warning says that it isn't pushed (#1078).
- A write that fails after the view left its repository now says so, in a notification that names the repository (#1078).
- Two open history tabs whose folders have the same name add the name of a folder above it, such as "Git: shop (work)" and "Git: shop (home)" (#1070).
- `@noldova/git.protocol` has the new method `git.pushDestination`, with `GitPushDestinationParams` and `GitPushDestination`, and `GitPushParams` takes an optional `destination`; a push whose address no longer matches it is refused as `Stale` (#1078).
- The three modules need Noldova Desktop 0.0.99 or later instead of 0.0.97, and the packages take the `@noldova/desktop` packages from 0.0.99 (#1065, #1069).
- The window parts use `@noldova/ui.components.angular` 0.0.144 and `@angular/cdk` 22.3.6 (#1067, #1076).

## 0.0.90

- A repository's history tab is now named "Git: " and its folder's name, such as "Git: shop", and has Git's icon; a tab that the window restores after a restart gets both too (#1060).
- The window parts use the code editor's packages 0.0.23 (#1059).

## 0.0.89

- The Git module now takes `@noldova/checkpoints.protocol` 0.0.31, so an app with Checkpoints 0.0.31 holds one copy of it (#1052).
- The window parts use `@noldova/ui.components.angular` 0.0.142 (#1055).

## 0.0.88

- In a large repository whose files' times git's index doesn't know, as after a checkout or a copy, Git's status and line counts no longer stay slow. After a status of a second or more, git refreshes a private copy of the index in the module's own work folder, and the next reads use it. The repository's own index is only read (#1029).
- Where a partial clone left out what a diff needs, the diff's place has Load it, which loads only that from the repository's remote and then shows the diff. Nothing is loaded without the click (#1046).
- `@noldova/git.protocol` has the new `GitCode.ContentMissing` and `GitNames.loadDiffMethod` (#1046).
- The three modules need Noldova Desktop 0.0.97 or later instead of 0.0.96, and the packages take the `@noldova/desktop` packages from 0.0.97 (#1048).
- The window parts use `@noldova/ui.components.angular` 0.0.141, as they do since 0.0.87 (#1042).

## 0.0.87

- Git's diffs, a new or deleted file's too, have no background of their own, so the view's color shows behind them, solid or see-through. Changed lines, the selection and found words keep their colors, and the merge view's editors stay solid, as they stand in cards (#1040).
- Another module can read what happened in a repository through the service `git-github.repositoryEvents`: issues and pull requests opened, comments made, and pull requests whose checks passed or failed, each with whether the person who caused it can write to the repository. It gives no title, text, name or token (#1028).
- `@noldova/git.github.protocol` has the new interface `IGitHubRepositoryEvents` and `GitHubNames.repositoryEventsService`, and `@noldova/git.hosting.protocol` has the new `RepositoryEventKind`, `HostRepositoryEvent` and `HostRepositoryEvents` (#1028).

## 0.0.86

- Every Git command the module starts by itself, without a person's click, runs none of the commands a repository's own configuration or hooks folder names: no hook, filter or other program. A person's own commit, switch, pull or push keeps its hooks and filters, as before (#1033).
- An agent's request, and `git.pullHooks`, also name the hooks set as `hook.<name>` in the configuration, which Git runs since 2.54 (#1033).
- In a partial clone, a read no longer loads content that was left out. A diff or a file's text that needs it says that the content isn't on the computer yet. A status there leaves out renames and line counts, and `git.predict` can answer `Unavailable` (#1033).
- In a large repository, where one `git status` takes many seconds, the module runs it less often, and never twice at once in one worktree. The pause before the next check grows with the time the last status took, up to a minute, so a change made outside the app can show that much later there. A write in the app, and showing the window again, still read at once (#1023).
- A repository isn't checked while no window that watches it shows, and is checked once when one shows again (#1023).
- When a status is stopped at its time limit, the Git view keeps its lists, with a notice that they may be old and **Check again** (#1023).
- `@noldova/git.protocol` has the new method `git.visible`, with `GitVisibleParams`, and the new event `git.statusStopped`, which carries `GitChanged` (#1023).
- Pointing at a changed file, a folder or a remote branch no longer moves or shortens its name: its buttons show in the place of its counts and letter. A long name can be cut a little earlier than before, and a conflict's text stays shown beside its button (#1024).
- Git's own pages have no background of their own, so the view's color shows, solid or see-through: the history, the workspace, the GitHub run, and the Azure DevOps pull request and work item (#1019).
- The footer of an Azure DevOps pull request stands below the part that scrolls, and no longer over it (#1019).
- The neutral icons in Git's, GitHub's and Azure DevOps's views have the shared components' icon color and size, so the small ones in chips, the signature line and the sorted column are a little larger (#1017).
- The three modules need Noldova Desktop 0.0.96 or later instead of 0.0.90, and the packages take the `@noldova/desktop` packages from 0.0.96 (#974, #1011, #1015).
- `@noldova/git.window` needs the packages of `@noldova/code.editor` from 0.0.22 instead of 0.0.20 (#1003, #1035).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.140 instead of 0.0.135 (#1009, #1013, #1017).

## 0.0.85

- `git-github.readPullRequest` reads a pull request again when one of its check runs ends before it starts. GitHub sends some skipped check runs so, with an end one second before the start, and earlier versions then couldn't read the pull request at all. Such a check run now shows as one that took no time (#995).
- A check run or review with a part that is missing or of the wrong kind no longer keeps the whole pull request from being read, and doesn't make it look better than it is. A check run without a status shows as queued, and one that ended without a conclusion as failed. A review whose state can't be read shows as "Review couldn't be read"; it takes the place of the person's approval, never of their request for changes (#995).
- The GitHub module's log names each field of a check run or review that couldn't be read, and the failure's message names the field when a whole answer can't be read, such as "GitHub's answer couldn't be read: mergeable_state." Neither holds the field's value (#995).

## 0.0.84

- The pull request a row shows, the pull request list in the Git panel, and the pull requests and review requests on the workspace page are read again about every 3 minutes, on GitHub and on Azure DevOps. This happens only while they are shown and the window has the focus; what is shown stays until the answer is there. Before, they were read again only when the window took the focus or while a check ran (#977).
- The pull request lists and the review requests are also read again when GitHub sends an event about one of the repository's pull requests that the window follows. This works only for an account that GitHub has let into its Event Streams preview (#976).
- When reading the pull request list in the Git panel fails, the rows stay and a row above them says why. For a used-up rate limit of GitHub it says until when, has no **Try again** before that time, and the list reads itself afterwards (#977, #987).
- The GitHub module reads lists with at most ten requests at a time for each account, and what the person asked for goes first. After GitHub refused a request for a rate limit, the module sends no more of the reads that limit holds until the time GitHub names, or for a minute when it names none (#987).
- The workspace page reads a repository's pull request list once, however many of its folders it shows (#977).
- After a search for review requests, other reads ask GitHub again. Before, the module took the search's small limit for the account's own and could answer from what it had kept for up to a minute, so a pull request that was just merged could still show as open (#990).
- `IGitPullRequests` in `@noldova/git.window` has a new optional method `changesOf`, and `refresh`, `refreshBranch` and `refreshReviews` a new optional argument `isQuiet`. A host without them works as before (#976, #977).
- `CheckPoll.follow` in `@noldova/git.window` also reads about every 3 minutes while no check runs, and has a new optional argument `isLive` that leaves these reads out (#977).
- `RepositoryQuery` in `@noldova/git.hosting.protocol` has a new optional field `isQuiet`, written only when it is true (#987).

## 0.0.83

- An app's window can approve a GitHub pull request, request changes, merge it or close it. `git-github.readPullRequestActions` answers what the signed-in account may do with it now: whether it may review, merge and close, the ways to merge that the repository and the base branch allow, and each rule that isn't met yet or that the module can't check. `git-github.changePullRequest` then does one of these (#953).
- `git-github.changePullRequest` takes requests only from the app's window, and no tool offers it to an agent. It reads the pull request again first, and sends nothing when it has another head commit or base branch than the person saw, or when a merge would skip a rule the person didn't agree to skip. It sends the request once and never repeats it; when the answer is lost, it says so (#953).
- `@noldova/git.hosting.protocol` has the types for both: `PullRequestActions`, `PullRequestActionRequest`, `PullRequestActionAnswer` and `MergeRule`, with the enums `PullRequestAction`, `PullRequestActionOutcome`, `PullRequestBlock`, `MergeMethod` and `MergeRuleKind`. This module's own windows don't show the actions yet (#953).

## 0.0.82

- Another module's runtime part can ask whether GitHub shows a repository to the account the module reads it with: the service `git-github.references` has a second method, `canReadAsync`. With it, a missing issue can be told apart from one in a repository the account can't read, since `readAsync` answers `null` for both. `readAsync` stays as it was (#978).
- A merged or closed `github.com` pull request no longer keeps one of the account's 100 event subscriptions for up to 24 hours. Once no view shows it and two reads, five minutes apart, say that it is merged or closed, the module deletes the subscription, and only one that GitHub made for it. When a subscription was deleted elsewhere, a closed pull request gets no new one, and a reopened one is followed again (#972).
- The log says once, when it changes, whether live updates from GitHub run for an account: on, no free place, refused with GitHub's reason, or no answer. It names no account and no pull request. They run only for an account that GitHub has let into its Event Streams preview; for every other one pull requests are read on a timer, as before (#972).

## 0.0.81

- Another module's runtime part can read one issue or pull request without a token: `@noldova/git.github` publishes the service `git-github.references`, an `IGitHubReferences`. It reads with the account the module reads that repository with, on `github.com` and on a GitHub Enterprise server. `null` means that GitHub answered "not found", which it also does for a repository the account can't read. Every other failure rejects with its reason (#966).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.90 instead of 0.0.89, and the three modules need Noldova Desktop 0.0.90 or later. The window packages depend on `@noldova/desktop.protocol` and `@noldova/desktop.window` 0.0.90 (#968).

## 0.0.80

- **Amend** turns off by itself once the last commit is no longer the one it was turned on for, such as after a switch of branches or a commit made elsewhere, or once that commit can't be amended any more, such as after a push. The commit's message leaves the field with it; a message the person edited stays (#910).
- An amend offers the last commit's whole message, as it was written. Before, a body over 64 KiB was cut. A message over 1 MiB isn't offered: the field stays empty and a notice says why (#910).
- `git.commitMessage` answers a commit's whole message, as `GitCommitMessage` in `@noldova/git.protocol` (#910).
- After a discard, the banner offers to undo that discard. Before, it could name and undo another operation, made at the same moment by a teammate or another window (#914).
- `git.discard` answers the `GitJournalEntry` it recorded, or `null` when it recorded none. Before, it always answered `null` (#914).
- The full diff of a staged rename compares the file with the one it came from. Before, the whole file looked added. One change or chosen lines of it can be unstaged, and the rename stays staged. A rename whose old path isn't UTF-8 still looks added (#934).
- `GitFileTextsParams` in `@noldova/git.protocol` takes `originalPath`, the old path of a staged rename, as a last, optional parameter (#934).
- When a cherry-pick or a revert has nothing left to commit, the Conflicts document says so and offers **Skip this commit** in place of the commit, as the Git view does (#945).
- A shown Azure DevOps link is read once at the start, not twice, when the accounts are known before the sign-in's answer (#936).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.135 instead of 0.0.134 (#951).

## 0.0.79

- **Commit** ends a merge whose conflicts were all resolved to the branch's own content. Before, the commit card refused it, since nothing was staged, and only **Commit the merge** in the banner ended it (#911).
- When a cherry-pick or a revert has nothing left to commit, the view says so and **Skip this commit** is its main button, since Git can't continue it. For a rebase with no conflict and nothing staged, the commit card points to **Continue the rebase** (#911).
- `GitOperation.commitsUnchanged` in `@noldova/git.protocol` tells whether the operation under way can be committed with nothing staged (#911).
- Two folders whose paths differ only in letter case no longer share a typed commit message on macOS, nor do two whose paths differ only by a backslash in a name on macOS and Linux (#912).
- `GitRepositories.readPushedMessagesAsync` takes the commit the branch was at before the push, as a last, optional parameter, and then leaves out the messages of commits the branch had already. It also leaves out a commit that a force push only copied: one with the author, the author's time and the whole message of one of the newest 100 commits the branch lost. A class that extends `GitRepositories` needs no change (#947).

## 0.0.78

- Unstaging a renamed file takes both of its paths out of the index, from its row, its folder or for all staged changes. Before, the old path stayed staged as deleted. A renamed file's inline diff shows its edits, not a whole new file (#913).
- A diff or a conflict can be searched in a selection only: **Find in selection** keeps the search and Replace all to the selected part. The find bar has a new layout, in which nothing moves while the number of matches changes. Both come with the code editor 0.0.20.
- In the conflict view, undoing a deletion over several conflicts puts each one back where it was. Before, taking a side for one of them then replaced the whole result. A conflict with no base text and one empty side opens as unresolved. Both come with the code editor 0.0.20.
- `@noldova/git.window` needs the packages of `@noldova/code.editor` from 0.0.20 instead of 0.0.19.
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.134 instead of 0.0.133, and `@noldova/git` on `@noldova/checkpoints.protocol` 0.0.30 instead of 0.0.29.

## 0.0.77

- A file's diff opens again at the line where you left it, on both sides, while neither of its texts changed. The window remembers the last 50 files and writes nothing to disk. The buttons to stage, unstage or revert one change show only once the texts are compared (#867).
- A click from one changed file to the next no longer makes the bar above the diff lose its count and grey its buttons for a moment. The file's name, the count, the buttons and the diff change together, and the new file takes no press or typing before it shows (#925).
- **Force push** and **Commit and push** only ever push the branch and commit the person confirmed or committed. Before, a switch to another branch at that moment could push the other branch (#909).
- A module can read the messages of the commits a push brought to a remote branch, with `GitRepositories.readPushedMessagesAsync`. A class that extends `GitRepositories` needs the new method (#916).
- The packages need Noldova Desktop and the `@noldova/desktop` packages from 0.0.89 instead of 0.0.82, and `@noldova/git.window` needs the packages of `@noldova/code.editor` from 0.0.19 instead of 0.0.18 (#926, #867).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.133 instead of 0.0.125, and `@noldova/git` on `@noldova/checkpoints.protocol` 0.0.29 instead of 0.0.27 (#907, #929).

## 0.0.76

- A check run's page can run the run again or cancel it, for an account that may change the run. **Re-run** offers the failed jobs, all jobs or the job on the page; both ask first, and only a person's click in a window can send it (#4).
- The GitHub packages have what this needs: `git-github.changeRun` with `RunActionRequest` and `RunActionAnswer`, and `HostRunDetail.isChangeable` (#4).

## 0.0.75

- Copy as Markdown on a log gives the whole selected text, not only the lines in view. It needs Desktop 0.0.77 or later, which the new range below brings (#834).
- The packages need `@noldova/desktop` packages from 0.0.82 instead of 0.0.76, and `@noldova/context` packages from 0.0.24 instead of 0.0.23 (#834, #875).
- They use `@noldova/checkpoints.protocol` 0.0.27 (#879).

## 0.0.74

- `@noldova/git.window` shows the first file of each language with its colors at once. It prepares the languages of the changed files while the page is idle, one after another (#871).
- The last file's diff stays in view until the next one is drawn, where the document was empty for some frames at every click. It goes at once for a binary file or one that can't be read (#865).
- `@noldova/git.window` needs the packages of `@noldova/code.editor` from 0.0.18 instead of 0.0.16 (#863).

## 0.0.73

- `@noldova/git.window` keeps a typed commit message, for each repository, until it's committed or the person empties the field, also after another repository was shown and after a new start of the window. Before, opening a file in the Git view deleted it (#866).
- The Git view stays as it is while a diff opens: the opened list of changes no longer folds, and nothing is read again (#866).
- A commit that ends while the view is hidden, or shows another repository, no longer pushes the repository shown by then (#866).
- The packages need the packages of `@noldova/context` from 0.0.23 instead of 0.0.21 (#868).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.125 instead of 0.0.123 (#855).

## 0.0.72

- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.26 instead of 0.0.25 (#857).
- `@noldova/git.window` takes the code editor's packages from 0.0.16 instead of 0.0.15: a file or a comparison with very long texts blocks the window for less time (#853).

## 0.0.71

- On a screen scale such as 125% or 150%, no row of pixels of an Azure DevOps pull request's page shows under its footer any more (#822).
- An app can ask which repository a fork was made from, with the read `git-github.readRepositoryOrigin`, and `git-github.readBranchPullRequest` also takes a fork's branch, named `owner/repository:branch` (#849).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.123 instead of 0.0.120 (#844).

## 0.0.70

- On Linux and macOS, Git no longer opens the app's own databases as files of a working tree, since closing such a file dropped SQLite's lock on the database. Such a file shows as binary and without line counts, and a save over it is refused; every other file is read as before (#839, #836).
- A copy into or out of a long log keeps the line the person chose, also when text above or below the log changes while that line is scrolled away. While a drag from one long log into another is still held, a copy has every line of both (#830, #823).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.120 instead of 0.0.119 (#830), and the packages use `@noldova/checkpoints.protocol` 0.0.25 instead of 0.0.23 (#841).
- The packages need the packages of `@noldova/context` from 0.0.21 instead of 0.0.20 (#832).

## 0.0.69

- GitHub and Azure DevOps say when they wait for the system's keyring, such as the macOS Keychain, and go on by themselves once it answers. Nothing says "signed out" or offers a sign-in meanwhile, and the app's start doesn't wait for it. `SignInState` has the new `Restoring`, so an app that reads these models itself takes the new `@noldova/git.hosting.protocol` together with the modules (#824, #805).
- A copy of a selection that runs from the page into a step's log holds every line of the log between its ends, also those that aren't drawn (#821, #807).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.119 instead of 0.0.118, take the packages of `@noldova/code.editor` from 0.0.15 instead of 0.0.14, and use `@noldova/checkpoints.protocol` 0.0.23 instead of 0.0.22 (#818, #820, #826).

## 0.0.68

- A check of a pull request that is a GitHub Actions job opens in the app, on a page with the run's jobs, the chosen job's steps and each step's log. The failed step is open, and its log stands at the error. While the run goes, the page is read again every 20 seconds. A log is only ever shown as text. Any other check still opens in the browser (#809, #4).
- When the computer can't keep a sign-in, or the list of added and chosen accounts, the app says so and says what helps. A list that couldn't be saved is tried again the next time the same change is made. `HostSignIn` has the new `failureDetail` and `HostAccountList` the new `notKept`, so an app that reads these models itself takes the new `@noldova/git.hosting.protocol` together with the modules (#814, #800).
- Git requires Noldova Desktop 0.0.76 or later in the range `>=0.0.76 <0.1.0` (#813).

## 0.0.67

- A link to a branch on GitHub shows as a link reference in an app that draws it in a template. In 0.0.66 it stayed a plain link there, with an `NG0600` error in the log. Starting a link's read writes no signal any more, for every kind of link, on GitHub and on Azure DevOps (#808).
- `git-github.readStepLog` reads the log of one step of a GitHub Actions job, as `HostStepLog`: its text with the numbers of its error lines, at most its last 4 MiB, or why there is none (#804).

## 0.0.66

- A link to a branch on GitHub shows as a link reference with a card: the branch's name, its latest commit, and its newest open pull request in the same repository. The hosting protocol has `ReferenceKind.Branch`, `HostBranch` and `git-github.readBranch`; a `Record` over `ReferenceKind` must cover the new kind (#788).
- The chips in view of issues, pull requests, work items and runs are read again when the window takes the focus, and on GitHub also when an event names the pull request, so a merged pull request no longer stays "Open". Each chip is read at most once a minute, through the new `git-github.readReferences` and `git-azure-devops.readReferences` (#781, #782).
- A branch shows only its own pull request, never one from a fork's branch of the same name, on GitHub and on Azure DevOps (#793, #794).
- Switch to branch is off for a pull request from a fork. `headBranch` of `HostPullRequestRow` and `GitPullRequestRow` names a fork's branch with its fork, such as `octocat/hello-world:fix-bug` (#799).
- On a GitHub Enterprise server, every link of a card opens on that server, never on github.com (#798).
- Git's dialogs show Cancel on the left and the main button on the right (#778).
- `git-github.readRunDetail` reads a GitHub Actions run with its jobs and their steps, as `HostRunDetail`, `HostRunJob` and `HostRunStep` (#801).
- `HostPullRequestHeads.defaultBranch` names the repository's default branch when the host gives it with the list (#787).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.74 instead of 0.0.71, and the three modules need Noldova Desktop 0.0.74 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.74 instead of 0.0.71 and on the UI kit, `@noldova/ui.components.angular`, 0.0.118 instead of 0.0.115 (#777, #785, #780, #797).

## 0.0.65

- `@noldova/git` takes `@noldova/checkpoints.protocol` 0.0.22 instead of 0.0.21, so an app can use it together with Checkpoints 0.0.22 (#771).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.71 instead of 0.0.69, and the three modules need Noldova Desktop 0.0.71 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.71 instead of 0.0.69 and on the UI kit, `@noldova/ui.components.angular`, 0.0.115 instead of 0.0.110 (#760, #766, #762, #764, #768, #773).

## 0.0.64

- One-line rows in the Git, pull request, issue and board views are 1.5rem high with 0.125rem between them and corners of 0.25rem, like every row of the UI kit, and follow a theme that changes these sizes. A click between two rows reaches a row. The toolbars of the history and of the repositories table are 2rem high instead of 2.25rem, and the repositories table has no lines between its rows (#750, #736).
- An arrow key in the history always brings the chosen commit fully into view, also after a partial scroll and after the pane's size changed (#750).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.69 instead of 0.0.68, and the three modules need Noldova Desktop 0.0.69 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.69 instead of 0.0.68, on the UI kit, `@noldova/ui.components.angular`, 0.0.110 instead of 0.0.109, and on `@angular/cdk` 22.3.5 instead of 22.3.4 (#747, #750).
- `@noldova/git.window` takes the packages of code-editor, such as `@noldova/code.editor`, from 0.0.14 instead of 0.0.13 as its peers. In a diff, each side's header is as high as a row; in a merge, the buttons for the previous and the next conflict are as high as the buttons beside them, and the find bar's icon buttons as high as its fields (#750).

## 0.0.63

- On macOS, nothing waits any more for the system's file event service when a repository or the app closes. That could take up to 23 seconds. Git's watches there are Noldova Desktop's `MacFolderWatch` instead of Node.js's; Windows and Linux keep Node.js's (#742, #737).
- The pull request being looked at stays live on GitHub when the account's event subscriptions are nearly used up. It's asked for first and may use the places from 75 to 95 of GitHub's 100, and its place above 75 is given back once it isn't looked at any more. `PullRequestFollow` has `isOpened`, which says that the first pull request on the list is the one being looked at (#738, #658).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.68 instead of 0.0.66, and the three modules need Noldova Desktop 0.0.68 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.68 instead of 0.0.66 and on the UI kit, `@noldova/ui.components.angular`, 0.0.109 instead of 0.0.107 (#735, #733, #742).

## 0.0.62

- The diff document has a Wrap lines button after Next change. With it on, a line wider than its side takes several rows instead of scrolling sideways, and the two sides stay level. It's off at first. The choice applies to every open diff, also in the app's other windows, and is kept after a restart (#726, #383).
- A save no longer fails when the system's `cp` can't copy the file with everything it keeps, such as an access control list on a disk that can't store one. The file is then written in place, as a file with several hard links already is. A save is still refused when the disk is full, and the message names a full disk only when that's the reason (#718, #617).
- The focus ring of a link or a reference chip is drawn whole in the one-line texts of a commit's pull request, the history, the rebase steps, a repository's pull request and a review request. It used to be cut at the text's edge (#727, #721).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.66 instead of 0.0.64, and the three modules need Noldova Desktop 0.0.66 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.66 instead of 0.0.64 and on the UI kit, `@noldova/ui.components.angular`, 0.0.107 instead of 0.0.103, and `@noldova/git.window` takes the code editor's packages from 0.0.13 instead of 0.0.12 (#715, #726, #727).

## 0.0.61

- The pull request row of the Git view follows its pull request on `github.com` by GitHub's events, where the account has access to GitHub Event Streams. A finished check, a push, a review or a merge shows moments after it happens, also when no check ran before. The timer stays as it was, since GitHub sends no event for a check that starts, and without access nothing changes (#711, #658).

## 0.0.60

- `HostPullRequestHeads`, the answer of `git-github.readPullRequestHeads` and `git-azure-devops.readPullRequestHeads`, has `isVisible`. It's false when the host doesn't show the repository to the account that read it, or when no signed-in account belongs to its Azure DevOps organization. Such a repository used to look like one without open pull requests. The answer holds the field only when it's false, and a 0.0.59 reader refuses that answer, so an app that reads this list moves the protocol packages to 0.0.60 together with the modules (#708, #707).
- `git-github.followPullRequests` follows the `github.com` pull requests a window shows with GitHub Event Streams, a public preview. `git-github.pullRequestsChanged` names those that may have changed, and `git-github.livePullRequestsChanged` all that are live, so a view can read a pull request when something happened to it instead of on a timer. The Git view doesn't use it yet (#693, #658).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.64 instead of 0.0.63, and the three modules need Noldova Desktop 0.0.64 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.64 instead of 0.0.63 (#706).

## 0.0.59

- `git-github.readPullRequestBatch` reads up to 50 GitHub pull requests, named by number or by branch, each with its checks and its review decision, in one request for each account. A read by branch, a commit with more than 100 checks, or many newer pull requests from forks takes a few more. Read one at a time, each pull request takes four requests. The answer has one entry for each pull request, in the query's order: the pull request, or the reason it couldn't be read. One that fails doesn't fail the others (#691, #687).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.63 instead of 0.0.62, and the three modules need Noldova Desktop 0.0.63 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.63 instead of 0.0.62 (#699).

## 0.0.58

- The turning icon of a running undo or staging in the Git view, and of a branch switch in the repository panel, turns in 20 steps a second. It used to turn smoothly, which drew the window again for every frame of the screen. With the UI kit's 0.0.103 it steps at the same moments as the window's other animations (#694, #686).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.62 instead of 0.0.58, and the three modules need Noldova Desktop 0.0.62 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.62 instead of 0.0.58, on the UI kit, `@noldova/ui.components.angular`, 0.0.103 instead of 0.0.94, and on Angular 22.3.4 instead of 22.3.3 (#673, #676, #683, #685, #690).

## 0.0.57

- `git-github.readPullRequestHeads` and `git-azure-devops.readPullRequestHeads` read a repository's open pull requests past the first 100. They take a `PullRequestHeadsQuery`, a `RepositoryQuery` with an optional `page`, from 1; each page is one request, and `hasMore` says whether there may be another. The query for the first page is the same JSON as before, so an app and a module of different versions still agree on it; a 0.0.56 module refuses a later page. A pull request updated, opened or closed between the reads of two pages can be on both or on neither, until the next read (#668, #667).
- Show whitespace changes applies to the open diffs of every window of the app. A diff already open in another window used to keep the old choice until it was opened again (#662, #626).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.58 instead of 0.0.55, and the three modules need Noldova Desktop 0.0.58 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.58 instead of 0.0.55 and on the UI kit, `@noldova/ui.components.angular`, 0.0.94 instead of 0.0.92 (#661, #665).

## 0.0.56

- `HostPullRequestHead` has `headCommit`, the last commit of the branch a pull request merges from, for GitHub and for Azure DevOps, with no request more than before. It's `null` when it isn't known: Azure DevOps gives it only when its last test merge succeeded. A 0.0.55 reader refuses an answer with the new field, so an app that reads this list moves the protocol packages to 0.0.56 together with the modules (#655, #654).
- `git-github.readPullRequestCommitIds` answers which commits a GitHub pull request holds, by their full hashes, from one request. With 100 commits or more, signed out, or for a pull request GitHub doesn't show, it answers "not known" with no ids, never a part of them (#655, #654).
- The three window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.92 instead of 0.0.91 (#652).

## 0.0.55

- `git-github.readPullRequestHeads` lists a GitHub repository's open pull requests in one request: up to 100, the most recently updated first, each with its number, title, page, head branch and base branch, as `git-azure-devops.readPullRequestHeads` does for Azure DevOps. A head in a fork is named `owner/repository:branch`, so it never matches one of the repository's own branches. With 100 rows the answer has `hasMore` (#648, #647).
- The three window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.91 instead of 0.0.87 (#640, #642, #644, #646).

## 0.0.54

- Staging one new line of a reworked block puts it where the file has it. It used to go after the block's old lines, even when the file has it before them. A chosen line goes before, after or in the place of the old line it came from, by the rule the diff view lines up a reworked line by, from `@noldova/diff` 0.0.4. Where lines are as alike in more than one way and the chosen line's place depends on which, or the block is too large to compare, nothing is staged and the message says why. Unstaging follows the same rule (#636, #599).
- `@noldova/git` depends on `@noldova/diff` 0.0.4, and `@noldova/git.window` takes the code editor's packages from 0.0.12 and the kit, `@noldova/ui.components.angular`, from 0.0.87 (#636).

## 0.0.53

- In a narrow dock, a file several folders deep keeps its line counts and status letter whole, inside its row. They used to run past the row's end and were cut. Each row gives up only as much of its indent as its own counts need, so rows that fit keep their whole indent, and a file's open diff still starts where its row does. A conflict's text that doesn't fit ends in an ellipsis before the letter. This holds in the Git view, in a diff's files and in a pull request's files (#620, #590).
- `@noldova/git.window` takes the code editor's packages from 0.0.11 instead of 0.0.10 (#619).

## 0.0.52

- Saving a file from its diff leaves the old text or the new one, whole, so a full disk or an app that ends during the save can't leave it empty or cut short. On Linux and macOS a full copy with the new text takes the file's place, with the same mode, extended attributes and access control list. Where that isn't possible, as on Windows or for a file with more than one hard link, the file is written in place: the old text is kept in the repository's git folder first and put back when the write fails. When it can't be put back, the message names the kept file, or says to copy the text from the document where none could be kept. When the repository is next opened after a save was cut short, a notification names the file and where its old text is (#601, #591).
- A diff leaves out changes of whitespace at the start and end of lines, so a block moved a level deeper shows only the lines whose text changed. Show whitespace changes, in the diff's More actions menu, shows them too. It's off by default, every open diff in the window follows it, and the choice is kept after a restart. A file where only such whitespace changed says so in its diff (#621, #616, #624, #582).
- In a diff, the lines of a reworked block stand beside the ones they came from, and a changed line marks whole words (#621, #616).
- A folder's list in a diff's path, opened before the Git status had arrived, shows its loading row and then every changed file under the folder. It used to hold only the open file and stay that way (#613, #611).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.55 instead of 0.0.54, and the three modules need Noldova Desktop 0.0.55 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.55 instead of 0.0.54 and on the UI kit, `@noldova/ui.components.angular`, 0.0.86 instead of 0.0.85, and `@noldova/git.window` takes the code editor's packages from 0.0.10 instead of 0.0.9 (#610, #623, #621).

## 0.0.51

- Stage change and Unstage change put a change in its place in the index. Where the diff view splits one of Git's hunks into several changes, such as an edit inside lines that moved a level deeper, the change's lines landed in the wrong order. `git.stageChange` and `git.unstageChange` take the change's range of lines on each side with the texts it was counted in, and write nothing when the file no longer has those texts. `git.stageLines` and `git.unstageLines` also take the hunks the person saw, and refuse as stale when the file's changes aren't those any more (#585, #583).
- Chosen lines staged or unstaged in the Git view go in their place among the lines of their block that stay, such as only the new line of a changed pair, or a `try {` around lines that moved a level deeper. A choice with more than one possible place is refused, and nothing is written (#593, #586).
- The row of the file whose diff is in the active tab is marked as current in the Git view, in the tree and in the list, and to a screen reader. The mark follows the active tab. The row is scrolled into view when the diff came to the front another way than by a click in the list; closed folders and folded groups stay closed (#600, #596).
- `GitViewOptions.showsInlineDiff`, `true` by default, lets an app turn off the button that opens a file's diff inside the Git view's list: `GitViewOptions.showsInlineDiff.set(false)`, before the window part activates (#602, #595).
- The tooltips on a file's and a folder's row buttons name only the action: Stage, Unstage or Discard changes. The buttons' accessible names keep the path (#603, #594).
- While a file or folder row shows its buttons, its line counts and status letter are hidden whole instead of being cut under them, and its name ends where the buttons begin. A remote branch's name ends where Switch to branch begins (#587, #584).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.54 instead of 0.0.51, and the three modules need Noldova Desktop 0.0.54 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.54 instead of 0.0.51, on the UI kit, `@noldova/ui.components.angular`, 0.0.85 instead of 0.0.83, and `@noldova/git.window` takes the code editor's packages from 0.0.9 instead of 0.0.8 (#573, #589, #576, #598).

## 0.0.50

- A diff tab's header shows the file's path from the repository's top, in reading order, with the UI kit's address bar: each folder muted with its icon, then the file's name in the strong text color, with chevrons between them. A long path folds its first folders into More and keeps the file's name whole, and the name isn't capped while there's room. Choosing a folder or the file shows it in the system's file manager; a deleted path shows its nearest folder that still exists. A folder's chevron lists the changed folders and files under it that the Git view's status holds (#550, #545).
- The Git panel's rows no longer show a tooltip: a file's name, cut or not, a folder row, a diff hunk's header and a branch menu row. A cut file name's tooltip opened over the next row and took the pointer's click, so that row's file sometimes couldn't be opened. A cut name still ends in an ellipsis, and the icon buttons keep their tooltips (#577, #574).
- The Git view reads a status, a diff or a log in less time, which shows most with tens of thousands of changes: a message is converted to JSON values once, instead of again for each nested entry, hunk and line. With 25,000 changes, reading the status takes about half the time (#581, #580).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.83 instead of 0.0.82 (#550).
- The pointer stage scroll spec cancels its frame watcher in a `finally`; no package code changes (#569, #568).

## 0.0.49

- Staging or unstaging a file with the pointer no longer scrolls the Git pane. Once the pressed row left its list, the list took the focus and the browser scrolled the list's top to the pane's top, so the repository row, the branch card and the group headers left the view; the list now takes the focus without scrolling (#567, #566).

## 0.0.48

- Staging or unstaging from the Git view no longer reads the whole status again first when the change monitor can vouch that nothing changed since the status the click was based on: the whole tree is watched with no watcher failed, the repository has no submodule, nothing was noticed or written since that read began, and the read ended at most 5 s ago. The monitor writes a file in the git folder at the click and waits up to 500 ms for its event, so every earlier change has been seen. On Windows with 25,000 changes this saves about 1 s of a stage. A discard, every other write and a teammate's ask still read (#532, #436, #533).
- In the Staged and Changes lists, a file or folder row that was clicked and left keeps the focus but not the hover fill, so only the row under the pointer looks hovered. A focused action, such as Hide diff, stays shown, and the row's name is cut where the action's strip begins. A row the keyboard focused keeps its fill, actions and outline (#560, #559).
- In the repository card, a remote branch row that was clicked and left rests plain the same way, with its counts shown again; a focused Switch stays shown, and the row's name is cut where its strip begins. A selected row keeps the selection fill (#561, #559).
- The window packages depend on the UI kit, `@noldova/ui.components.angular`, 0.0.82 instead of 0.0.80 (#558, #557).
- The tests' repository fixture treats `ENOTCONN` from git's closed stdin as a closed pipe, as it does `EPIPE`; no package code changes (#563, #562).

## 0.0.47

- The diff document draws an added or deleted file with its one side from the first frame. Its first read waits for the Git view's status while one side is empty, instead of showing two panes for a moment and then dropping to one (#548, #544).
- A file row in the Git panel's Staged and Changes lists no longer shows its whole path as a tooltip. It shows the file name only while an ellipsis cuts it, and the row's accessible name still carries the path (#551, #549).
- A pull request's check rows, on GitHub and Azure DevOps, take each state's glyph from the UI kit with the state named beside it: a spinner while running, a hollow circle while queued, then passed, failed and skipped glyphs. A running check no longer reads as an idle grey dot (#552, #547).
- Pressing a file's stage or unstage button with the pointer leaves no row chosen once that row leaves its list, while staging from the keyboard keeps the focus on the next row. Each file row's action buttons form a named group (#546, #543).
- Every panel's right edge, and the history toolbar's, follows the UI kit's `--nol-content-padding-inline` instead of a fixed 0.75rem, so it lines up with the content edge under the dock's tabs. A commit message's lines are 1.5 high, as the kit's Markdown paragraphs are (#554, #553).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.51 instead of 0.0.47, and the three modules need Noldova Desktop 0.0.51 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.51 instead of 0.0.47, and on the UI kit, `@noldova/ui.components.angular`, 0.0.80 instead of 0.0.76 (#525, #531, #537, #535, #539, #554).

## 0.0.46

- The Git view's file and folder rows, in its file groups and in the diff document's file list, take their height from the UI kit's `--nol-tree-row-height`, with 1.625rem where no theme sets it, so a host that makes its trees denser gets the Git view's rows the same height. The space between rows stays 0.125rem. A long file group measures its row step again whenever that height changes, including when a group first drawn hidden is shown (#527, #526).
- `@noldova/git` and the root take `@noldova/checkpoints.protocol` 0.0.21 instead of 0.0.20, so a host can ship checkpoints 0.0.21 with one copy of that package (#527).

## 0.0.45

- Links to a GitHub Actions run, one of its jobs, or a commit show as link reference chips and cards, read with the signed-in account. A run card shows the workflow, the conclusion, the duration, the branch, the short commit and when it ran; a commit card shows the short hash, the message's first line, the author, when, and the lines changed. `@noldova/git.hosting.protocol` adds `ReferenceKind.Run` and `ReferenceKind.Commit`, and `@noldova/git.github.protocol` adds the `git-github.readRun` and `git-github.readCommit` methods (#518, #485).
- In the Git view, a write whose status read fails as stale, or gives way to a newer read, stays busy until the newest read answers, so a Commit clicked right after a stage no longer goes out on the status from before it (#507, #498).
- The diff document shows its change count only once its first comparison has landed, instead of "0 changes" for a file that has changes (#514, #511).
- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.47 instead of 0.0.44, and the three modules need Noldova Desktop 0.0.47 or later. The window packages depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.47 instead of 0.0.44, and on the UI kit, `@noldova/ui.components.angular`, 0.0.76 instead of 0.0.74 (#519, #513).
- The release runs through .github's v2.66.0 workflows (#504).

## 0.0.44

- 0.0.43 reached npm for only some packages, so 0.0.44 is the release that carries 0.0.43's changes to every package.
- The release runs through .github's v2.65.0, whose pipelines tool tries a publish again when npm can't record a package's provenance, and gives the publish 50 minutes (#502, #501).

## 0.0.43

- In the Git view, a commit clicked right after a stage is no longer refused as moved when another status read started during the stage: the view shows the status read after the stage, so the commit goes out on the status git left (#497, #496).

## 0.0.42

- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.20 instead of 0.0.19, so an app on Checkpoints 0.0.20 keeps one copy of the protocol (#484).
- 0.0.41 reached npm for only some packages, so 0.0.42 is the release that carries 0.0.41's changes to every package.

## 0.0.41

- `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.44, and the three modules need Noldova Desktop 0.0.44 or later (#491).
- `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.44 instead of 0.0.43, and on the UI kit, `@noldova/ui.components.angular`, 0.0.74 instead of 0.0.71 (#491).

## 0.0.40

- An app can show the Git hosts' link chips in text outside any repository, such as a chat with no folder (#481, #480):
  - `GitLinkReferences.of` and `IGitLinkReferences.referencesFor` take `string | null`, and `null` reaches each host as is.
  - With `null`, GitHub's source knows the links that name their repository, such as `owner/repo#N`, and no bare `#N`. Azure DevOps' source knows a work item or pull request by its full address.
  - Outside a repository, an Azure DevOps work item's card offers no Create a branch, which needs a repository, and `opens` is asked only with a folder.
- The packages take desktop 0.0.43, the kit 0.0.71 and Angular 22.3.3:
  - `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.43 instead of 0.0.41, on `@noldova/ui.components.angular` 0.0.71 instead of 0.0.70, and on Angular 22.3.3 instead of 22.3.2.
  - `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.43, and the three modules need Noldova Desktop 0.0.43 or later.

  So an app moves its desktop packages to 0.0.43, the kit to 0.0.71 and Angular to 22.3.3 with them (#479, #483).
- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.19 instead of 0.0.18, so an app on Checkpoints 0.0.19 keeps one copy of the protocol (#489).

## 0.0.39

- The Git module keeps out of the home folder's protected folders (#457, #456):
  - "Add repositories" doesn't walk into them, whether its scan starts at the home folder or above it. On macOS they are `Desktop`, `Documents`, `Downloads`, `Library`, `Movies`, `Music`, `Pictures` and `Public`; other systems have none.
  - The module never watches the files of a worktree that is the home folder or holds it. On macOS, where git would read the protected folders, such a worktree gets no background `git status` either and is read again when the person acts in it; on other systems it is checked every 5 seconds while it shows. The module's log says which.
- The packages take desktop 0.0.41:
  - `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.41 instead of 0.0.40.
  - `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.41, and the three modules need Noldova Desktop 0.0.41 or later.

  So an app moves its desktop packages to 0.0.41 with them (#462, #461).
- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.18 instead of 0.0.17, so an app on Checkpoints 0.0.18 keeps one copy of the protocol (#471, #468).

## 0.0.38

- The Git module marks the approval details whose value already says what it is with Noldova Desktop's `isBare`, so an app can show them without their labels: a commit's Message and Files, the Files of stage, unstage and resolve conflict, a branch switch's Changes and a push's Commits. Every other detail keeps its label, and the values are unchanged (#453, #452).

## 0.0.37

- A long stage shows its progress and can be cancelled, and git is never stopped part way (#425, #415):
  - `git.stage` runs `git add` with 2,500 paths to a run, one run after another, each with its own time limit. A stage that fails after its first run keeps what it staged, as one write that one undo reverses.
  - `@noldova/git.protocol`'s `GitPathsParams` gains `progress`, a constructor argument after `all` and before `reader`, written only when set. A caller that passes `reader` to the constructor positionally moves it one place. A `git.stage` call that gives a progress id gets `git.stageProgress` events (`GitStageProgress`: the id, how many files git has added and how many it takes).
  - The new `git.cancelStage` (`GitStageCancelParams`) cancels the stage with that progress id. The stage stops before git's next run, keeping what git has staged; cancelled before git first runs, it fails as `Cancelled` with nothing staged. It is for the app's main process only.
  - In the Git view, once a stage has run for a second, a banner shows how many of its files git has added, with Cancel.
- The Git view stays busy after a write until it has read the status again, so a Commit clicked as a stage ends no longer goes out against the status from before the stage and does nothing. A commit the status moved under now warns that nothing was committed, keeping its message (#445, #444).
- A git run with no input closes its standard input without writing to it, so a git that ends at once no longer leaves a broken pipe in Noldova Desktop's log (#445, #444).

## 0.0.36

- The packages take desktop 0.0.40:
  - `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.40 instead of 0.0.39.
  - `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.40.

  So an app moves its desktop packages to 0.0.40 with them (#435).
- The window packages take the kit 0.0.70: `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/ui.components.angular` 0.0.70 instead of 0.0.69. An app moves its kit to 0.0.70 with them to keep one copy of it (#417).
- With 25,000 changes, the Git view shows its lists before git has counted their lines, stage and unstage move the rows at once, and opening a file's diff reads only that file (#428, #426):
  - `@noldova/git.protocol`'s new `GitStatusParams` (`folder`, and `counted`, which defaults to true and is written only when false) is `git.status`'s request. A caller that sends only `folder` gets the counted status as before.
  - `@noldova/git.protocol`'s `GitDiffParams` gains `path` for `git.diff` and `git.diffTotals`, a constructor argument before `reader` and a JSON field written only when set. A caller that passes `reader` to the constructor positionally moves it one place.
  - `@noldova/git.window`'s `GitRuntimeClient.statusAsync(folder, counted = false)` reads without line counts unless asked, and `diffAsync(folder, scope, path = null)` takes a path. `GitViewStateService.diffAsync(scope, path)` takes the row's path, and the new token `GitViewStateService.countsLines`, provided as false, reads no counts.
  - `git.statusEntries` answers a page of any of a repository's last 4 paged statuses, no longer only the latest, until a status that fits one page clears them.
- On Windows, each git run of the module passes `-c core.fscache=true`, so a status of 25,000 changes takes about 0.15–0.2 s instead of 0.5–0.8 s. It's an option on the module's own runs, never written to a configuration, and a working folder whose configuration sets `core.fscache` to false keeps it off (#439, #431).
- The Git view's Staged and Changes groups fold from their headers, and stay folded while the view is open. Their headers end with icon buttons that act on the whole group, also on files a long list doesn't show: Unstage all on Staged, and Discard all and Stage all on Changes. Discard all asks first with the counts and keeps a checkpoint to undo. If the status moved while its dialog was open, it reads the status again and asks again (#432, #427).
- The branch card's "Switch or create a branch" chevron keeps its full size beside a long branch name. The card gains an Open history button, Pull, Push and Publish become icon-only buttons with their names as labels and tooltips, and the undo list's button is named Recent actions (#433, #429, #430).
- A discard writes one line to the module's log when its call ends, naming each step it took with its time in milliseconds and counting its paths without naming any (#422, #227).

## 0.0.35

- The Git view shows every change, no longer only the first 10,000, and stage, unstage and discard take any number of them (#414, #399):
  - `git.status` lists every entry within its 32 MiB output. Past 4 MiB of entries it answers the first page with `more: true`, and the new `git.statusEntries` (`GitStatusEntriesParams`, `GitStatusEntries`) answers the rest by fingerprint and count. `GitStatus` gains `more`, a constructor argument before `reader`, so a caller that passes `reader` positionally moves it one place.
  - `@noldova/git.protocol`'s `GitPathsParams` gains `all`, every change of the call's kind with no paths, which Stage all and Unstage all send, and takes up to 20,000 paths, up from 10,000. A folder path stands for the status's changes under it.
  - `git.stage`, `git.unstage` and a discard's `git restore` run one git command for any number of paths, with the paths on its input, so the command log shows that command without them.
  - A long Changes list draws only the rows near the screen.
- The repository picker's open list gives each repository its full path on a third line, under its branch, cut with an ellipsis and shown whole in a tooltip, so two clones with the same name and branch read differently (#412, #387).
- `@noldova/git` finds the checkpoints module's service with `@noldova/checkpoints.protocol`'s `CheckpointsService.is`, by the protocol's brand, so a service under `checkpoints.service` that only has the same method names is no longer taken (#419, #212).

## 0.0.34

- The window packages take the kit 0.0.69: `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/ui.components.angular` 0.0.69 instead of 0.0.68. An app moves its kit to 0.0.69 with them to keep one copy of it (#404).
- A file or folder row in the Git view shows one focus outline around the whole row, its actions included, only when the keyboard focuses it. A click, a touch or a script that puts focus back on the row shows none, so a clicked row no longer shows the browser's focus ring (#400, #394).

## 0.0.33

- The packages take desktop 0.0.39:
  - `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.39 instead of 0.0.38.
  - `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.39.

  So an app moves its desktop packages to 0.0.39 with them (#391).
- The window packages take the kit 0.0.68: `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/ui.components.angular` 0.0.68 instead of 0.0.63. An app moves its kit to 0.0.68 with them to keep one copy of it (#375, #382).
- The window packages take code-editor 0.0.8: `@noldova/git.window`'s `@noldova/code.editor`, `@noldova/code.editor.angular`, `@noldova/code.editor.diff`, `@noldova/code.editor.diff.angular`, `@noldova/code.editor.merge.angular` and `@noldova/code.editor.textmate` peers start at 0.0.8 instead of 0.0.6, so an app moves its code-editor packages to 0.0.8 with it (#389, #402).
- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.17 instead of 0.0.16 (#386).
- The diff document follows the diff redesign (#384, #369):
  - Its change actions, Stage, Unstage and Revert this change, sit in the code editor's gutter strip on the current change, in place of bars inside the code.
  - A header over each side names it, "Staged" and "Working tree", or "HEAD" and "Staged" for a staged file, with its counts.
  - One toolbar row holds the file's name and folder, the change count, Previous and Next change, Stage or Unstage all changes in the file, and More actions, with Open file and Discard or Unstage all.
  - A file with nothing on one side, such as an untracked or deleted file, opens in one pane with only that side's lines.
- The repository picker tells same-named repositories apart: when two of its repositories share a name, case aside, the closed picker adds a muted hint after the branch, the last two folders of the repository's path, and its screen-reader label names the hint too (#398, #387).
- The repository picker stays in place while a diff of one of its repositories is in front, naming that repository, and keeps what it showed while the next diff opens, so the Git view no longer jumps when a file is clicked. A document of another repository still hides it. A choice in the picker shows the chosen repository until the document in front is brought to the front again (#398, #392).
- A folder row in the Git view offers its files' actions on hover and keyboard focus: Discard and Stage in Changes, and Unstage in Staged, each acting on every file under the folder in that group. Discard asks first, naming the folder and how many files it holds (#395, #393).

## 0.0.32

- `@noldova/git.window`'s `GitFolder.provide` takes an optional third argument, `inFront`. It is a `Signal<boolean>` that says whether the app's own document, the one its folder belongs to, is in front.
  - With it, the Git views use the app's folder only while that document is in front.
  - While the document is away, as when a diff Git opens replaces the app's preview tab, they keep the app's last answer as long as a Git document is open or a diff Git opened has yet to show. Once neither is true, they show No folder.
  - So the Git view keeps its rows, its closed folders and the focus of the row clicked while a diff opens over the app's document, another replaces it, and the app's document comes back. It no longer drops to No folder and Loading in between.
  - Without `inFront`, `provide` works as before (#370).
- The packages take desktop 0.0.38:
  - `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/desktop.window` and `@noldova/desktop.protocol` 0.0.38 instead of 0.0.36.
  - `@noldova/git`, `@noldova/git.github` and `@noldova/git.azure-devops` take `@noldova/desktop.protocol` and `@noldova/desktop.runtime` from 0.0.38.

  So an app moves its desktop packages to 0.0.38 with them (#358).
- The window packages take the kit 0.0.63: `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/ui.components.angular` 0.0.63 instead of 0.0.62. An app moves its kit to 0.0.63 with them to keep one copy of it (#354).
- `@noldova/git` depends on `@noldova/checkpoints.protocol` 0.0.16 instead of 0.0.15 (#379).

## 0.0.31

- The window packages take code-editor 0.0.6: `@noldova/git.window`'s `@noldova/code.editor`, `@noldova/code.editor.angular`, `@noldova/code.editor.diff`, `@noldova/code.editor.diff.angular`, `@noldova/code.editor.merge.angular` and `@noldova/code.editor.textmate` peers start at 0.0.6, so an app moves its code-editor packages to 0.0.6 with it (#363).
- The conflict views' scrollbars meet their boxes' borders again. The Conflict view's base text and each side of the conflict list set code-editor's `--nol-code-editor-inset` and `--nol-code-editor-block-inset` to their old padding, and drop the padding of their own. So the text keeps its place, and the scroller fills the box, with its scrollbar at the box's border and bottom edge (#363, #359).

## 0.0.30

- The window packages take code-editor 0.0.4: `@noldova/git.window`'s `@noldova/code.editor`, `@noldova/code.editor.angular`, `@noldova/code.editor.merge.angular` and `@noldova/code.editor.textmate` peers start at 0.0.4, so an app moves its code-editor packages to 0.0.4 with it (#357).
- The Git pane's changed files, the pull request Files tab and a commit's files start as a tree instead of folders. Folders and List stay in each layout menu, and a choice in the Git pane still applies to every group (#352).
- Clicking a changed file's name in the Git pane opens its diff as a document in the center group, `git.diffDocument`, while the row's expand button still shows the inline diff. Changes show the index beside the editable working tree, whose edits are saved to the file; Staged shows HEAD beside the index, both read-only. There is one document per file and side, opened as a preview tab. `@noldova/git.window` adds `@noldova/code.editor.diff` and `@noldova/code.editor.diff.angular` 0.0.4 and `@noldova/context.collections` 0.0.20 to its peers (#355, #360).
- Two runtime methods back the document. `git.fileTexts` reads a path's two sides as text, with `GitFileTextsParams` and `GitFileTexts`, and marks a side over 4 MiB or not UTF-8 as binary. `git.saveFile` writes the edited text with `GitSaveFileParams`. It writes only an existing regular file of the working tree, outside any git folder, through one handle, keeps the file's line endings and byte order mark, and refuses the save as `Stale` when the file no longer holds the text the document last read. The three classes are exported by `@noldova/git.protocol`, and `GitNames` adds `fileTextsMethod` and `saveFileMethod` (#355).
- Each change of a Changes document carries Stage this change and Revert this change, and each change of a Staged document Unstage this change, on a bar at the change's start. Stage and Unstage write any pending save first and stage the change's lines through `git.stageLines` and `git.unstageLines`. Revert puts the change's original lines back as one undo step and saves them with the file's main line ending (#360).

## 0.0.29

- `@noldova/git` takes Checkpoints' protocol 0.0.15: its `@noldova/checkpoints.protocol` dependency moves from 0.0.14 to 0.0.15, so an app that installs Checkpoints 0.0.15 beside Git holds one copy of the protocol, and an app still on Checkpoints 0.0.14 holds two (#346).
- The window packages take the kit 0.0.62: `@noldova/git.window`, `@noldova/git.github.window` and `@noldova/git.azure-devops.window` depend on `@noldova/ui.components.angular` 0.0.62 instead of 0.0.60, so an app moves its kit to 0.0.62 with them to keep one copy of it (#344).

## 0.0.28

- An app that works in several folders can give the Git view those folders as roots, with `GitFolder.provideRoots(context, roots, chosen)` beside `GitFolder.provide`. `roots` is a signal of folders and `chosen` a writable signal of the chosen repository. Each root is scanned with `git.scanRepositories` as it joins, four at a time. The view shows the chosen repository while it is listed, or while the roots are still being scanned, so a choice kept across a restart holds; otherwise it shows the first root's first repository. A removed root drops its repositories, and a failed scan is logged. The disposer `provideRoots` returns stops the scans (#339).
- `GitRepositoryPickerComponent` heads the Git view when the roots hold more than one repository. It shows the shown repository's name, branch and changed files, and its menu lists every repository with its own; choosing one sets `chosen`. It is hidden while a History, Conflicts or Rebase document is in front or an app shows a folder, and shown while such a document is only kept, where a choice releases the kept hold (#339).
- `git.scanRepositories` answers `Repository` with the repository's top folder as its one repository, so a root deep inside a repository shows the repository, not the subfolder. `GitRepositoryScan` accepts at most one repository for `Repository` (#339).

## 0.0.27

- Every package takes context 0.0.20: the `@noldova/context.*` peers are `>=0.0.20 <0.1.0`, so an app that installs Git moves its context packages to 0.0.20 with it (#331).
- Every package needs Noldova Desktop 0.0.36 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.36, and the window packages pin Noldova Desktop 0.0.36's packages (#335).
- A branch's pull request checks are read again while they run. The hosting protocol's `BranchQuery` gains `isFresh`, false by default, which skips the host module's one-minute reuse of its answers. `@noldova/git.window` exports `CheckPoll`, which a host row makes in its component's injection context to read again every 20 seconds while a check runs, or 60 seconds while the window lacks the focus. GitHub and Azure DevOps name the time to ask again after a rate limit, as `rateLimitedUntil` in the failure's details (#332).
- Git's runtime reports each running write to Noldova Desktop as work, with `beginWork` on the full `IRuntimePartContext` it is given, so the question before a quit or an update restart lists it, such as `Git: Rebasing in site`. A host that gives the runtime part its own context must answer `beginWork`; Noldova Desktop 0.0.36 does. Stopping that work cancels the write. Deactivating the part stops every running write, waits for each to end, and refuses any write after it as `Unavailable`. Each write method has its own work name, and a write without one is refused before it runs, with the runtime's internal `WriteUnnamedException`, so a write added later can't show under a vague name (#337).

## 0.0.26

- Every package takes context 0.0.19: the `@noldova/context.*` peers are `>=0.0.19 <0.1.0`, so an app that installs Git moves its context packages to 0.0.19 with it (#325).
- The window packages take the kit 0.0.60: their `@noldova/ui.components.angular` peer starts at 0.0.60, the kit Noldova Desktop 0.0.35 accepts (#325).

## 0.0.25

- Git takes any Checkpoints and Terminal release in a range rather than one exact version: the module's optional dependencies in `module.json` are `checkpoints` at `>=0.0.12 <0.1.0` and `terminal` at `>=0.0.16 <0.1.0`, so an app can ship a newer Checkpoints or Terminal without a Git release (#318).
- Every package needs Noldova Desktop 0.0.33 or later, the first that reads a range for a module's dependency: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.33, and the window packages pin Noldova Desktop 0.0.33's packages (#318).
- `@noldova/checkpoints.protocol` is 0.0.14 (#321).

## 0.0.24

- Git needs terminal 0.0.16 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.16 (#308).

## 0.0.23

- Git needs checkpoints 0.0.12 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.12, whose watch of a folder keeps its fsmonitor daemon when the daemon answers that anything may have changed (#302).
- Every package needs Noldova Desktop 0.0.32 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.32, and the window packages pin Noldova Desktop 0.0.32's packages (#298).

## 0.0.22

- Git needs terminal 0.0.14 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.14 (#290).
- Every package needs Noldova Desktop 0.0.31 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.31, and the window packages pin Noldova Desktop 0.0.31's packages and `@noldova/ui.components.angular` 0.0.57 (#290, #281).

## 0.0.21

- Git needs terminal 0.0.13 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.13 (#282).
- A running undo can be cancelled until it starts to change the repository: `git.undo` takes an optional `progress` id, the new `git.cancelUndo` cancels the undo with that id, and the new `git.undoProgress` event says when it has started writing, after which a cancel is ignored. `GitUndoParams` takes `progress` last, after `reader`. The Git view shows a running undo in a banner with Cancel, which turns off once the undo writes (#276).
- The Repository panel warns, titled by the action asked for, when a switch from a Remotes row's double-click or a rename is asked for while one of its writes runs, naming the write still running. A switch to the branch it shows as current, or an unchanged rename, posts nothing (#273).

## 0.0.20

- Every package needs Noldova Desktop 0.0.30 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.30, and the window packages pin Noldova Desktop 0.0.30's packages, `@noldova/ui.components.angular` 0.0.56 and `@angular/cdk` 22.3.2 (#275).
- Git needs terminal 0.0.12 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.12 (#275).
- The undo of a stash apply or pop is refused once a path the apply changed has changed since, rather than putting the stash's version back over the edit (#262).
- An undo whose checkpoint the checkpoints module no longer holds is refused, and its entry leaves the journal, so Undo stops offering a write that can't be undone (#269).
- Edit > Undo posts Git's refusal or failure of an undo as Undo's failure notification, `git.actionFailed` titled "Undo", as the Git view's Undo does (#270).
- A write the Git view holds while another runs, asked for from a command, a menu or the branch card's name, posts a warning, `git.actionWarning` titled by the action asked for, that names the write still running (#271).
- Each refusal of an undo names a next step for its case, such as where to look at what moved, or to turn the checkpoints module on and undo again (#272).

## 0.0.19

- Git needs checkpoints 0.0.11 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.11. Its comparison of a checkpoint with the folder walks only the paths that changed since its newest whole capture, through Git's fsmonitor daemon, and its comparison of a checkpoint captured with given paths, such as a stash apply's or a discard's, reads only those paths, so both take far less time in a large folder; checkpoints 0.0.11 takes Noldova Desktop 0.0.29 or later (#264).
- Every package needs Noldova Desktop 0.0.29 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.29, and the window packages pin Noldova Desktop 0.0.29's packages, `@noldova/ui.components.angular` 0.0.52 and Angular 22.3.2 (#246).

## 0.0.18

- Git's actions report what they refused, what failed, or what went through with something to look at, as notifications that stay in the notification list until dismissed, rather than as a line in each view. `GitActionNotices`, exported from `@noldova/git.window`, posts them as `<module>.actionFailed`, `<module>.actionWarning` and `<module>.actionDone`, which each module's `module.json` declares, titled by the action as its control names it. This covers the Git view's and History's writes; the Repository view's branch, tag and stash actions; conflict resolution; Clone; a pull request thread's replies and resolves; Azure DevOps' votes, Complete, auto-complete, Abandon, Add reviewer, New branch and Switch account, and the pull after completing; and GitHub's Switch account and Add account. The sign-in flows and the Azure DevOps branch dialog's "base not found" stay inline (#256).
- A push refused because the branch is behind posts its failure, titled `Push: <name>`, with Fetch and Force push… as actions. Force push runs the new `git.forcePushChanges` with the offer's folder, branch, upstream and expected remote commit, asks first, and pushes with a lease against that commit; without arguments it is disabled and pushes nothing. Fetch fetches the named repository. Either says what to do instead when no Git view shows that repository, when Git is busy there, or when the view couldn't read it (#256).
- Undo commit is held, with a tooltip saying why, when the commit is pushed or there is none, rather than refusing after the click (#256).
- The Dashboard keeps every repository opened and not removed, with no limit, as `GitRecentRepositories.opened`, kept as `git.openedRepositories` in the window's storage, so a folder scan that adds more than twenty keeps them all; the recent list keeps its twenty. A repository whose name another row shares shows its parent folder after its name, muted, on the Dashboard and in workspaces (#256).
- The workspace page and the Dashboard sort by any column: a click on a header sorts by it, ascending, and a second reverses it, with an arrow on the sorted header. Each column sorts by its value, and a row with nothing in it, such as None, Sign in or Unavailable, goes last. The Dashboard starts by Repository, ascending; a workspace starts in its own order, which Move up and Move down set, and a third click returns it there. Each page keeps its order in the window's storage, as `git.workspaceSorts`, and a removed workspace's order goes with it (#257).

## 0.0.17

- Git needs checkpoints 0.0.10 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.10. Its comparison of two checkpoints lists only the files that differ, its capture of given paths writes only what changed since the store's newest checkpoint, and its preview and restore of a few paths of a large checkpoint take far less time (#250).
- Git needs terminal 0.0.11 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.11, so an app that ships terminal 0.0.11 builds with Git (#252).

## 0.0.16

- The Commit view is its own part, `GitPart.Commit`, so an app can take History without it. History is taken while the Repository view, Workspaces or the Commit view is, and the Commit view while the Repository view or Workspaces is; `null` still takes every part. Without the Commit view, a click on a commit in History opens it in the new Commit document, `git.commitDocument`, one per repository, which shows the commit History has chosen in the same commit detail and titles its tab by it, such as "Commit 0123456: site", or "Commit: site" while none is chosen (#239).
- Git needs checkpoints 0.0.9 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.9. Its preview, plan and restore of given paths, such as a discard's, and its read of one path list only those paths of a large checkpoint, so they take far less time (#241).
- Every package needs Noldova Desktop 0.0.24 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.24, and the window packages pin Noldova Desktop 0.0.24's packages and `@noldova/ui.components.angular` 0.0.50 (#219, #221).
- The code editor's packages, the window package's optional peers, start at 0.0.3 (#223).

## 0.0.15

- An undo of a discard, or of a stash apply or pop, waits at most 2 minutes for the checkpoint's preview and 2 minutes for its restore, and the Git view is never held longer. A preview past that undoes nothing, saying to try again; a restore past that, or a cancelled one, frees the view at once and says the checkpoint may still be putting files back. Git then refuses every write to that repository, saying an undo is still putting files back, until the restore ends. An undo that never answered held the Git view busy for good before (#229).
- An undo of a discard checks only the paths it puts back, before and again after the preview: a branch, tag or other file that changed since no longer refuses it, and a put-back path that changed refuses it, restoring nothing. The Git view now shows why an undo was refused, and passes an undo that fails outside Git to the error handler, rather than looking done (#229).
- An app can choose which of the window part's parts it takes, through the new `GitViewOptions.parts` and `GitPart`: the Git view, History, the Repository view and Workspaces. `null`, the default, takes every part, so an app that sets nothing is unchanged. A part left out is never registered, so it reaches no layout, Reset layout, menu, Search or shortcut; the Repository view and Workspaces bring History, which they open. The Conflicts document with its Conflict view, the command log, the accounts page and the status bar stay with every choice. The new `GitHistorySelection.isAvailable()` says whether History is taken: without it a pull request's Commits tab opens a commit on its host, Azure DevOps' pull request updates and a work item's linked commits show commits unlinked, and the Git view offers only Initialize in a folder that isn't a repository (#233).
- Git needs checkpoints 0.0.8 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.8, which bounds every wait on its own Git processes and fails at once a cancelled request still waiting for its folder (#231).

## 0.0.14

- A discard, or a stash apply or pop, waits at most 2 minutes for the checkpoint before it. Past that it stops the capture and changes nothing, and the message says the checkpoint didn't finish within 2 minutes, to try again, and to restart the app if it happens again. A capture that never answered held the change for good before (#217).
- Git needs checkpoints 0.0.7 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.7. Its capture, preview and restore of given paths, such as a discard's, read only those paths and the folders above them, rather than the whole folder (#215).

## 0.0.13

- A discard, or a stash apply or pop, checkpoints only the paths it changes, rather than the whole working folder, so a repository with large untracked files no longer refuses it. It names each path as the folder stores it, so a name stored decomposed on macOS, or in another case where names ignore case, is still held and the change can be undone; a path Git lists that no single stored name matches is refused before anything changes. When the checkpoint before it is refused, the message says nothing was changed and what to do: choose fewer files, or move large ones out, when they are over the checkpoints module's size limit, which the message names; free disk space; wait for a restore that is running; or open a moved repository again. Git needs checkpoints 0.0.5 when an app ships checkpoints: `@noldova/checkpoints.protocol` and the module's optional `checkpoints` dependency in `module.json` are 0.0.5 (#209, #210).
- Clone drops a password typed into an https or http address, and a host token typed as its user name, so neither reaches git's command line or the new repository's remote address or reflog. When the host then asks for a sign-in, the failure is `CredentialsNeeded` and says the address's secret wasn't used. Clone runs on any installed Git, with no version refusal. `CredentialsNeededException` takes an optional message (#173).
- The Clone dialog's account tab groups repositories by owner and marks forks; the list can be refreshed, a filter finds repositories the first read didn't load, and the destination is one path the person can edit (#197).
- A commit author on a GitHub Enterprise server gets their picture from that server, and falls back to Gravatar only while Settings → Git → Show Gravatar pictures (`git.gravatar`) is on (#198).
- In a narrow Changes panel, a hunk's header text ends in an ellipsis before its Stage or Unstage action, with the whole header in a tooltip while it is cut, and stays in view while the code scrolls sideways (#204).
- Every package needs Noldova Desktop 0.0.21 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.21, and the window packages pin Noldova Desktop 0.0.21's packages (#201).

## 0.0.12

- Clone a repository… opens its dialog in an app, from a workspace's Add repository menu, its empty state and Search, rather than only the dialog's backdrop. The Clone dialog takes its window part's context from the workspace that opens it (#192).
- Each stash in the Repository panel has a menu with Apply, Pop and Drop, and each one can be undone from the journal as other writes are. Pop drops the stash only after a clean apply. An apply or pop that conflicts leaves the files in conflict and opens the Conflicts screen. With no operation in progress, that screen heads the files "Resolving conflicts on <branch>", without Abort or Continue. The runtime's new `git.stashApply`, `git.stashPop` and `git.stashDrop` take `GitPickParams` with the stash's commit, for the app's main process only. `@noldova/git.protocol` adds `GitNames`' `stashApplyMethod`, `stashPopMethod` and `stashDropMethod`, `UndoMode`'s `StashApply` and `StashDrop`, and `GitJournalEntry`'s `stash`. A consumer's `Record` over `UndoMode` must now cover the two new modes. A consumer that constructs `GitJournalEntry` with a `reader` must pass `stash` before it, because the new parameter comes ahead of `reader` (#189).

## 0.0.11

- The window clones a repository and starts one in a folder. Add repository, on the Dashboard's and a workspace's toolbar, is a menu with Add a local repository…, Clone a repository… and Initialize a repository…, and Search runs `git.cloneRepository` and `git.initRepository`, which start on the Dashboard. The Clone dialog takes a URL, or a repository from a signed-in GitHub or Azure DevOps account's list, filtered by name and picked with the arrow keys; a folder to clone into, which it remembers, and a name it takes from the address; it shows git's phase and percent, stops the clone on Cancel through the runtime's new `git.cancelClone`, and keeps a failure's own message in the dialog. A clone or an init goes onto the page it was started from and opens. `GitHostFeature` in `@noldova/git.window` adds `CloneList`, for a host module whose cards' accounts can list their repositories (#177).
- The "Not a Git repository" state in the Git view and on the History page offers Initialize repository, which starts a repository in the folder and shows it, and its message says to initialize one there rather than to run `git init` (#183).
- The runtime's new `git.clone` and `git.init` make a repository in a folder the person picks, for the app's main process only, and journal what they made. A clone takes an https, http, ssh, scp-style or local address and a new or empty folder, publishes its progress as the `git.cloneProgress` event, and removes what it made when it fails or is cancelled. `@noldova/git.protocol` adds `GitCloneParams`, `GitCloneCancelParams`, `GitCloneProgress`, `ClonePhase`, `GitNames`' `cloneMethod`, `initMethod`, `cancelCloneMethod` and `cloneProgressEvent`, and `GitCode`'s `UrlRefused`, `HostUnreachable`, `RepositoryNotFound`, `FolderNotEmpty` and `AlreadyRepository`, which a consumer's `Record` over `GitCode` must now cover (#164, #177).
- The GitHub and Azure DevOps runtimes answer the repositories a signed-in account can clone, at most 300, through `git-github.readRepositories` and `git-azure-devops.readRepositories`, each with only that account's token sent only to its host. `@noldova/git.hosting.protocol` adds `HostRepository`, `HostRepositoryList` and `HostingNames.readRepositoriesMethod`, and the host protocols add `GitHubNames.readRepositoriesMethod` and `AzureDevOpsNames.readRepositoriesMethod` (#167).
- The repositories found under a folder that isn't a repository open each in a history tab of its own, from the Git view and the History page, rather than onto the Dashboard, and still join the recent repositories; once some are found, the "Not a Git repository" state offers Open the repositories found…, which shows the list again without a second look, leaving out the ones gone since (#168).
- Opening a repository's history by another spelling of its folder, with `\` for `/`, a trailing separator, or another letter case on Windows and macOS, shows its open tab rather than a second one (#176).
- Git's panels and the Git view's file groups use the kit's section header, 1.75rem high, with the spacing between sections as it was (#170).
- Git's group headings over rows use the kit's section header too: the file lists' "N files changed", with the History's and commit detail's `+N −N` totals as its detail, a pull request's Comments, with its open-thread count, and the sections of an Azure DevOps pull request and work item (#186).
- The GitHub Enterprise sign-in describes the token on the host's new-token page with the name of the app the person signed in from, rather than a fixed name (#180).
- Every package needs Noldova Desktop 0.0.20 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.20, and the window packages pin Noldova Desktop 0.0.20's packages and `@noldova/ui.components.angular` 0.0.47 (#179, #155, #170).
- `@noldova/git`, `@noldova/git.github`, `@noldova/git.azure-devops`, `@noldova/git.protocol` and `@noldova/git.hosting.protocol` have a new peer dependency, `@noldova/context.core` `>=0.0.18 <0.1.0`, which an app that installs them must now install too; the window packages already had it (#101).
- Git needs terminal 0.0.9 when an app ships terminal: the module's optional `terminal` dependency in `module.json` is 0.0.9 (#188).

## 0.0.10

- A write cancelled, or out of time, after its git work finished is recorded in the journal and reported as done, rather than as an outcome that isn't known. An undo of a made branch that is cancelled or runs out of time while it removes the branch's settings stops there, still shows in the journal and the Undo menu, and names each branch whose settings it kept. An agent's write tool cancelled after its point of no return answers `OutcomeUncertain` with the detail `git.writeDone`, that the write is done and recorded, and the status read after it (#142).
- Recent actions lists the journal's actions the first time it opens in a session, by click or by ArrowDown or ArrowUp, rather than "No actions yet" (#157).
- The Git view's actions are commands that Search and Show all commands find, and that take a key in Settings › Keyboard shortcuts: `git.fetchChanges`, `git.pullChanges`, `git.pushChanges` (Mod+P), `git.stashChanges` (Mod+Shift+S), `git.stageAll`, `git.commitChanges` and `git.newBranch` (Mod+Shift+N). Each runs on the open Git view, on when its button is, and none is on while no Git view is open (#159).
- Every panel's rows end on one right edge, 0.75rem inside the panel, where the dock header's last action ends, and inside a bordered card on the card's own content edge; History's date column is right-aligned, and its rows, header and toolbar field keep that edge while the list scrolls (#153).
- Every package needs Noldova Desktop 0.0.19 or later: the modules' `noldovaDesktop` range and the runtime packages' `@noldova/desktop.*` peers start at 0.0.19, the window packages pin Noldova Desktop 0.0.19's packages, and both protocols' `@noldova/context.json` peer starts at 0.0.18, as their `@noldova/context.exceptions` peer already does (#166).

## 0.0.9

- Add repository on a folder that isn't in a repository looks through its subfolders, four levels down, and offers the repositories it finds in a dialog, all ticked, adding the ones still ticked. It says when it stops at 1,000 repositories or 10,000 folders, or can't read the folder. The runtime's new `git.scanRepositories` method answers a `GitRepositoryScan` with a `ScanEnd`, both new in `@noldova/git.protocol` (#56).
- In the Workspaces and Repository panels, a header's add button lines up with the counts and labels beside it (#64).
- A sign-in or sign-out with GitHub or Azure DevOps reads every view's pull requests again at once, the Pull requests section, the commit detail's card and Azure DevOps' Your vote included, rather than when the window next takes the focus (#66).
- A folder that isn't in a repository shows one calm empty state, "Not a Git repository", in the Git view, the History page and the Repository panel, and the window looks in its subfolders and offers the repositories it finds, adding the ticked ones to the Dashboard and never the folder itself; the Dashboard shows a listed folder that is no longer a repository in one muted cell with Remove, and a history keeps its folder among the recent repositories only once it reads one (#67).
- A GitHub commit's detail shows the pull request that brought it in, with its checks and review decision, through the GitHub runtime's new `git-github.readCommitPullRequest` method and `GitHubNames.readCommitPullRequestMethod` in `@noldova/git.github.protocol` (#80).
- The Command log lists its commands oldest first, with no heading, help text or lines between rows, and keeps the newest in sight as commands arrive and as the tab resizes, unless the person has scrolled up (#78).
- Signing out of Azure DevOps clears what the open pull request and My work items documents, and the Pull request and Work item views, read with the account, says the person is signed out with Sign in, and signing in reads them anew (#77).
- The window's first layout, and the one Reset layout returns to, has Workspaces then Repository in the left dock, the documents in the middle, Git then the Commit view, now a plain view shown by default, in the right dock, and the command log hidden at the bottom; `@noldova/git.window` exports the Dashboard as `GitDashboardComponent` for an app's placeholder, which refuses to show while Git's window part isn't active, and `GitDetailView` takes a plain view and a page's `settled` signal (#81).
- Every package needs Noldova Desktop 0.0.18 or later: the modules' `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.18, the `@noldova/context.*` peers of the modules and the window packages, and the protocols' `@noldova/context.exceptions` peer, at 0.0.18, and the window packages pin `@noldova/ui.components.angular` 0.0.44 (#86, #88, #93, #96).
- The GitHub runtime keeps several accounts and reads each repository with the account whose login is the user name in its remote's `https` address, else the one picked for it, else the only one signed in, else the first that can read it; the user name stays in memory in the main process and is never answered or logged. `@noldova/git.hosting.protocol` adds `HostAccountEntry`, `HostAccountList`, `AccountQuery`, `AccountPick`, `RepositoryAccount` with `isNamedByRemote`, `FolderQuery`, `HostingNames`' four account methods, `useFolderMethod` and `accountsChangedEvent`, an optional `account` on `HostReviewRequest` and `SignInFailure.AlreadyKept`, which a consumer's `Record` over `SignInFailure` must now cover; `@noldova/git.github.protocol` adds `IGitHubAccess.accessForAsync`, which an implementer of `IGitHubAccess` must add, taking a `GitHubAccessQuery` whose optional checkout folder lets the remote's user name choose the account for that call, `GitHubAccessGrant.host` and the account names in `GitHubNames`, `useFolderMethod` among them. Review requests merge every signed-in account's, labelled by login, a pull request opens as the account the request names, the first account keeps the sign-in an earlier version kept, and no account is added until the kept accounts' list is read, which keeps an unreadable list as it is (#83, #90, #103, #104).
- The GitHub window shows a card for each account, titled and pictured once it is signed in, an account dialog with each account's section and Add another GitHub account, and, while more than one account is signed in, the repository's account under its host row with Switch account, or "picked by the remote's address" with no switch when the remote's user name chose it; Needs you names the account a review request was listed for. `@noldova/git.window` adds an optional `account` and `person` on `GitHostCard`, an optional `account` on `GitPullRequestRow` and `GitHostAccounts.chosenAccount` (#84, #90).
- Across repositories is a document in the middle rather than a hidden view, opened from its button on the workspace page's toolbar, the Dashboard's included, and from the View menu, through the new `git.openAcross` command; opening it again shows its tab (#82).
- The Azure DevOps module keeps several accounts, each signed in to its own organization: a repository reads with the account picked for it, else the first signed in to its remote's organization, and a pull request's vote, reply, thread change, completion and added reviewer go as that account. The first account keeps the sign-in an earlier version kept. Review requests and My work items merge every account signed in to the organization, each row naming the account it was listed for while more than one is, and a review request opens its pull request, and votes, replies and changes threads there, as the account it was listed for. `@noldova/git.azure-devops.protocol` adds `AzureDevOpsNames`' `readAccountsMethod`, `addAccountMethod`, `readRepositoryAccountMethod`, `pickAccountMethod`, `readOrganizationAccountMethod`, `readReferenceAccountMethod` and `accountsChangedEvent`, and its vote, reply and thread change methods take an optional `login`; `@noldova/git.hosting.protocol` adds `HostAccountEntry.place`, the account's organization or server, and `HostWorkItemDetail.account`; `GitPullRequestThreadsComponent` in `@noldova/git.window` adds the input `login`, the account to reply and change threads as (#94, #98, #103, #127, #139, #158).
- The Azure DevOps window shows a card for each account in Accounts and hosts, an accounts dialog with Add another Azure DevOps account, and, while two or more accounts are signed in to a remote's organization, the account its host row reads with, with Switch account. The host row, the branch's pull request, the pull request page, work items and reference chips count as signed in by the organization they show rather than by the first account; a signed-out row names that organization, and the pull request page shows the vote of the account that reads and votes there (#117, #129, #136, #144).
- GitHub Enterprise: Accounts and hosts has a GitHub Enterprise host, where a person signs in to a server with a personal access token that has the `repo` scope, from a link to the server's token page; a remote on a server an account is signed in to shows in the Git view and the Repository panel with its pull requests, checks and New pull request on that server, and that server's issue and pull request links, and `#7` in its repository's text, show as references. The GitHub runtime's new `git-github.signInWithToken` method, `GitHubNames.signInWithTokenMethod`, takes the server and token from a window only; `HostReference` in `@noldova/git.hosting.protocol` adds an optional `place`, the server, after `reader`; `accessForAsync` still refuses a host other than github.com (#100, #119, #122, #143).
- While a rebase, merge, cherry-pick or revert is in progress, the Git view's banner offers Resolve conflicts, Continue, Skip this commit and Abort, a rebase's Edit step included, and says when nothing is in conflict. `@noldova/git.protocol` adds the write `git.skipOperation` as `GitNames.skipOperationMethod`, which refuses a merge and a rebase's edit stop, and `GitOperation.editStop`, after `reader` in its constructor and false when its JSON leaves it out (#115).
- History's filter matches the paths each loaded commit changed, a rename's old and new path included, as well as its subject, author and id, through the new read `git.commitPaths`: `@noldova/git.protocol` adds `GitNames.commitPathsMethod`, `GitCommitPath` and `GitCommitPaths` (#125).
- A remote branch's row in the Repository panel's Remotes offers Switch to branch, at its end on hover, in its menu and on double-click, making the local branch that tracks it (#118).
- Undoing a write that made a branch, New branch or a switch to a remote branch, also removes the branch's `branch.<name>` settings, unless it had them before the write; an undo that puts the refs back but can't remove the settings still shows in the journal and the Undo menu (#126, #135).
- Every date and time the windows show follows Noldova Desktop's time and date format settings as they change, the Command log's times without seconds, and GitHub's rate-limit reset time too: `@noldova/git.hosting.protocol` adds `HostingNames.rateLimitedUntilDetail`, the failure detail holding that time, and `@noldova/git.window` adds `GitPullRequestList.limitedUntil` and `GitPullRequestList.failedBy` (#89).
- At a row's right end in Git's panels and documents, text, counts, badges, icon buttons and toolbar buttons end on the panel's content edge, where the dock header's last action ends, and a file row's actions show only while it is hovered, focused or open (#99).
- The Workspaces view lists Agents at work only while an agent provider is given, and no longer chooses it again by itself when a provider comes back (#128, #132).
- Breaks for an app that takes 0.0.8, and what it changes:
  - `GitRepositories` in `@noldova/git.protocol` adds the abstract method `readRemoteUserAsync`, which a subclass must implement (#90).
  - `HostReviewRequest` (#83) and `HostWorkItemDetail` (#98) in `@noldova/git.hosting.protocol` take `account` before `reader`: a caller that passes `reader` passes `account`, or `null`, first.
  - 0.0.8's `fromJson` refuses the new fields that 0.0.9 writes when they are set, such as `HostReviewRequest.account`, `HostWorkItemDetail.account`, `HostReference.place` and `GitOperation.editStop`, so an app moves every `@noldova/git.*` package to 0.0.9 together (#83, #98, #115, #119).

## 0.0.8

- `git.status` counts no lines for an untracked path swapped for a FIFO, or for a link to one, after it was checked, rather than waiting for a writer and never answering (#55).

## 0.0.7

- The Azure DevOps host module, three new packages that move with the others: `@noldova/git.azure-devops`, `@noldova/git.azure-devops.window` and `@noldova/git.azure-devops.protocol` (#32).
  It signs in with Microsoft or a personal access token, whose sign-in lists the token's scopes, reads and writes pull requests with their threads, replies, votes, reviewers and Complete, and reads the person's work items with the commits that name them.
  Its counts match Azure DevOps' pages: approvals count people, not the groups that carry a person's vote, checks take each pipeline's newest build, and a completed or abandoned pull request shows nothing still queued as running.
  A pull request's state shows in Azure DevOps' words, Active, Draft, Completed or Abandoned, and a work item's type in Azure DevOps' own icon, with when the item last changed.
- The Git window adds History and the commit detail, Conflicts with the editor's merge view, interactive rebase, the Dashboard with the Across repositories view, stash, the Undo menu over the write journal, which keeps the last 50 actions or the number set in `git.undoHistory`, from 1 to 500, ahead and behind of the upstream, and the detail views as dock tabs; the status bar follows the open repository's branch, upstream, changes and checks, with the diff's line totals from the new method `git.diffTotals` (#32).
- `git.watch` walks a folder's tree one walk at a time, so a folder made while a walk runs keeps one watch (#32).
- `git.watch` keeps each worktree's answers about what git ignores apart, forgets them once the worktree's index changes and, on Linux, watches a folder it skipped as ignored once a file added there makes git stop ignoring it, so a file added under an ignored folder is heard, and skips a folder removed before its watch starts rather than ending the watch (#32).
- Undo refuses a write that moved `HEAD` in another worktree of the repository, as it can only be undone there, and refuses to delete or move a branch another worktree has checked out, naming that worktree (#32).
- The repository panel's pull requests and tags are rows to select: a pull request's row opens its page and stays selected while the page is in front, and a tag's row shows its commit in History; its section titles take no hover and its Fetch all and New branch buttons are the kit's icon buttons; in History, choosing the changes row brings the Git view forward. `IGitPullRequests` adds the optional `isShown`, which a host module answers to select the row of the pull request whose page is in front (#32).
- `@noldova/git.hosting.protocol` adds `HostWorkItem.changedAt`, when the item last changed, `HostWorkItemType.image`, the type's icon as the host draws it, in SVG, `HostSignIn.address` with `HostSignIn.waitingInBrowser`, for a sign-in that waits in the browser, and `HostChanges.isCounted` with `HostChanges.uncounted`, for a host that doesn't count a pull request's lines and files; `@noldova/git.window` adds `GitBranchPullRequest.stateLabel`, the host's own word for a pull request's state, and `GitRepositoryLink.isActive`, which selects a host's row in the repository panel while its page is the active document, as the My work items row does.
  Each is optional in its constructor, after the published parameters, and JSON without it reads as null, or for `isCounted` as true.
- The modules take Noldova Desktop 0.0.17: `module.json`'s `noldovaDesktop` range and the runtime packages' Noldova Desktop peers start at 0.0.17, and the window packages take Noldova Desktop 0.0.17's packages, `@noldova/ui.components.angular` 0.0.35 and, as optional peers, the code editor's `@noldova/code.editor`, `@noldova/code.editor.angular`, `@noldova/code.editor.textmate` and `@noldova/code.editor.merge.angular` at 0.0.2, whose TextMate languages the window adds to the app's `CodeEditorRegistries` when the app hasn't; Git is built and tested with context 0.0.17 (#30, #32, #38).
- The Git module's optional dependencies move to the checkpoints module 0.0.4, with `@noldova/checkpoints.protocol` 0.0.4, and the terminal module 0.0.8 (#32).
- Edit → Undo and Mod+Z undo the open repository's last write, as the Undo menu does, while nothing editable has the focus, and Undo is greyed while that write can't be undone; a text field keeps its own undo (#32).
- A commit author with no picture on the repository's host shows their Gravatar picture, which the setting `git.gravatar` turns on by default: to read it, Git sends Gravatar a hash of each shown author's email (#32).
- Git's Settings page Accounts and hosts, `git.accounts`, where the host modules show their accounts, replaces the GitHub module's own page `git-github.account`: an app that opens the page by id opens `git.accounts`; nothing a person saved is kept under the old id (#32).
- The Undo menu's Recent actions name a fetch as Fetch and a rebase as Rebase, rather than by the method's name, such as "git.fetch on main" (#50).
- Breaks for an app that takes 0.0.6, and what it changes (#32):
  - New parameters come before `reader` in `BranchPullRequest` (`approvals`, after `reviewDecision`) of `@noldova/git.hosting.protocol`, and in `StatusUpstream` (`id`), `GitBranches` (`tracks`, `tips`), `GitStatus` (`uncheckedLfsFiles`, `fetchedAt`), `DiffFile` (`similarity`) and `GitDiff` (`totals`) of `@noldova/git.protocol`: a caller that passes `reader` passes the new arguments, or `null`, first.
  - These classes' JSON always carries the new fields, which 0.0.6's `fromJson` refuses, and 0.0.7's `fromJson` needs those of `@noldova/git.protocol`, so a 0.0.6 part and a 0.0.7 part can't read each other's answers: an app moves every `@noldova/git.*` package to 0.0.7 together, and drops any saved 0.0.6 JSON of these classes rather than reading it.

## 0.0.6

- Both modules take Noldova Desktop 0.0.11: `module.json`'s `noldovaDesktop` range and the runtime packages' Noldova Desktop peers start at 0.0.11, and the window packages take Noldova Desktop 0.0.11's packages and `@noldova/ui.components.angular` 0.0.21; Git is built and tested with context 0.0.10, and its context peers stay at 0.0.9 and up (#100, #105, #107).
- `documents/ARCHITECTURE.md` says why any module that names `git-github` as a dependency or an optional dependency may read `git-github.access`, the GitHub token's service (#103).

## 0.0.5

- `BranchPullRequest`, the answer to the GitHub module's `git-github.readBranchPullRequest`, and the agent tool `git_github_pr_checks` carry the pull request's review decision, `reviewDecision`, from each reviewer's latest review that approves or requests changes: `ChangesRequested` when one requests changes, else `Approved` when one approves, else `Waiting`, and `null` without a pull request; only the reviews of the repository's owner, members and collaborators count (#97).
  `BranchPullRequest.fromJson` refuses a field it doesn't know, so an app reading these answers moves its Git packages to 0.0.5 with the modules.
- Both modules take Noldova Desktop 0.0.10: `module.json`'s `noldovaDesktop` range and the runtime packages' Noldova Desktop peers start at 0.0.10, and the window packages take Noldova Desktop 0.0.10's packages and `@noldova/ui.components.angular` 0.0.20; the context peers of every package that takes context start at 0.0.9 (#57, #81, #83, #85, #88, #92, #95, #43).

## 0.0.4

- In a new layout, the Git view opens in the right dock's first group at order 20, so an app can put its own views at orders 10 and 30 around it in that group (#54).
- Both modules take Noldova Desktop 0.0.7: `module.json`'s `noldovaDesktop` range and the runtime packages' Noldova Desktop peers start at 0.0.7, and the window packages take Noldova Desktop 0.0.7's packages, Angular 22.3.0 and `@noldova/ui.components.angular` 0.0.15 (#41, #50).

## 0.0.3

- The GitHub module opens GitHub's device sign-in page, from Settings → GitHub and from the Git view's GitHub row, and its page for the app's access, Manage access on GitHub, in the person's own browser whatever the Links setting says, since both need the person's GitHub session; a pull request and a check's run still open where the setting says (#45).
- Both modules take Noldova Desktop 0.0.5: `module.json`'s `noldovaDesktop` range and the runtime packages' Noldova Desktop peers start at 0.0.5, and the window packages take Noldova Desktop 0.0.5's packages; the window packages' context peers start at 0.0.8, while the other packages that take context, the runtime packages, `@noldova/git.protocol` and `@noldova/git.hosting.protocol`, keep 0.0.7 (#18, #30, #39).
- The window packages take `@noldova/ui.components.angular` 0.0.12 and its size tokens in place of the windows' own sizes, at the same values (#33).

## 0.0.2

- The packages are published through npm's trusted publishing, with provenance, so the release stores no token.

## 0.0.1

- The first version of Git's seven packages, under the MIT License: `@noldova/git`, `@noldova/git.window` and `@noldova/git.protocol` for the local Git module, `@noldova/git.github`, `@noldova/git.github.window` and `@noldova/git.github.protocol` for the GitHub module, and `@noldova/git.hosting.protocol`, which every host module shares.
  The seven packages move together.
- `@noldova/git` holds `module.json`, the module `git`, and exports `./runtime` and `./window`, which give Noldova Desktop the runtime part and the window part; `module.json` names `>=0.0.1 <0.1.0` as its `noldovaDesktop` range.
  Its runtime part runs the person's own `git`, 2.39 or later, and answers `git.status`, `git.diff`, `git.branches`, `git.log`, `git.worktrees`, `git.pullHooks`, `git.watch` and `git.unwatch`, and the writes `git.stage`, `git.unstage`, `git.createBranch`, `git.switchBranch`, `git.commit`, `git.push` and `git.pull`, each a person's own click in the window; `git.changed` tells a watching window that a folder's status moved.
- It gives an agent 11 tools: `git_status`, `git_diff`, `git_log`, `git_branches`, `git_stage`, `git_unstage`, `git_create_branch`, `git_switch_branch`, `git_commit`, `git_push` and `git_pull`. `git_stage`, `git_unstage` and `git_create_branch` ask the person only when a hook of the repository would run, a stage meets a clean or process filter, or the hooks can't be read; `git_switch_branch`, `git_commit`, `git_pull` and `git_push` always ask, and a push to any branch but the one the agent's session made asks in every mode, offering only Allow once and Deny, as `documents/SECURITY-MODEL.md` says.
- `@noldova/git.window` gives the Git view, `git.view`: a folder's branch, changes, diff and commit.
- `@noldova/git.github` holds `module.json`, the module `git-github`, which depends on `git`, and exports `./runtime`, `./window` and the type `IGitHubAccess`.
  Its runtime part signs in to GitHub with GitHub's device flow and keeps the token in Noldova Desktop's secrets on this computer; it reads issues, pull requests and checks, and opens pull requests, and gives an agent 3 tools: `git_github_read`, `git_github_pr_checks` and `git_github_pr_create`, the last asking the person first, every time.
  Its window part adds the GitHub page in Settings, `git-github.account`, and a branch's pull request and checks in the Git view.
- `@noldova/git.protocol`, `@noldova/git.github.protocol` and `@noldova/git.hosting.protocol` hold what the parts exchange.
- The module packages, `@noldova/git` and `@noldova/git.github`, take Noldova Desktop's `@noldova/desktop.protocol` and `@noldova/desktop.runtime` at `>=0.0.1 <0.1.0` as peers; they, `@noldova/git.protocol` and `@noldova/git.hosting.protocol` also take context's `@noldova/context.exceptions` and `@noldova/context.json` at `>=0.0.7 <0.1.0`; `@noldova/git.github.protocol` takes none.
- The window packages' peers are all optional, so npm neither installs nor reports a missing one, and an app installs them itself:
  - `@noldova/git.window`: `@angular/common`, `@angular/core` and `@angular/forms` at `>=22.2.6 <23.0.0`, `@noldova/context.exceptions` and `@noldova/context.json` at `>=0.0.7 <0.1.0`, `@noldova/desktop.window` at `>=0.0.1 <0.1.0` and `@noldova/ui.components.angular` at `>=0.0.5 <0.1.0`.
  - `@noldova/git.github.window`: `@angular/common` and `@angular/core` at `>=22.2.6 <23.0.0`, `@noldova/context.json` at `>=0.0.7 <0.1.0`, `@noldova/desktop.window` and `@noldova/git.window` at `>=0.0.1 <0.1.0` and `@noldova/ui.components.angular` at `>=0.0.5 <0.1.0`.
    Its ranged peer on `@noldova/git.window` means an app that includes the GitHub module builds only with Noldova Desktop 0.0.2 or later, which accepts a ranged peer on another of Noldova's packages.
- Git builds and tests on Node.js 26.13.1 with npm 11.20.0, against Noldova Desktop 0.0.2, whose `@noldova/desktop.*` packages it pins exactly, and `@types/node` 26.
