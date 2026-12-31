/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostActorsCheck, HostCapabilities, HostItem, HostRepositoryEvents, RepositoryEventKind } from "@noldova/git.hosting.protocol";

/**
 * The names the GitHub module's parts share.
 *
 * @example
 * ```ts
 * import { GitHubNames } from "@noldova/git.github.protocol";
 *
 * console.log(GitHubNames.moduleId);
 * ```
 */
export declare class GitHubNames {
  /**
   * The module's id, as its module.json declares it.
   */
  public static readonly moduleId: string;

  /**
   * The public client id of Noldova's OAuth app on GitHub, which the device sign-in names; the app has no client secret.
   */
  public static readonly clientId: string;

  /**
   * The method that answers the sign-in as `HostSignIn` JSON from `@noldova/git.hosting.protocol`.
   *
   * @example
   * ```ts
   * import type { IWindowPartContext } from "@noldova/desktop.window";
   * import { GitHubNames } from "@noldova/git.github.protocol";
   * import { HostSignIn } from "@noldova/git.hosting.protocol";
   *
   * export async function readSignInAsync(context: IWindowPartContext): Promise<HostSignIn> {
   *   return HostSignIn.fromJson(await context.requestAsync(GitHubNames.readSignInMethod, null));
   * }
   * ```
   */
  public static readonly readSignInMethod: string;

  /**
   * The method that starts a device sign-in and answers the sign-in, which then waits with its code; a sign-in that already waits or is signed
   * in stays as it is.
   */
  public static readonly startSignInMethod: string;

  /**
   * The method that stops a sign-in that waits and answers the sign-in, signed out with no failure; it changes nothing otherwise.
   */
  public static readonly cancelSignInMethod: string;

  /**
   * The method that stops a sign-in that waits, forgets the kept token on this computer and answers the sign-in, signed out.
   */
  public static readonly signOutMethod: string;

  /**
   * The method that takes a `HostReference` as JSON and answers the pull request or issue as `HostItem` JSON, or null when signed out, when the
   * reference's host isn't `github.com`, or when GitHub can't show it (404); answers are cached, fresh for 60 seconds and then revalidated
   * with `If-None-Match`, and a 401 signs out with `Revoked` and fails with `Unauthorized`.
   */
  public static readonly readReferenceMethod: string;

  /**
   * The method that takes a `BranchQuery` as JSON, with the repository's path as `owner/repository`, and answers `BranchPullRequest` JSON: the
   * branch's newest pull request in that repository, with the check runs of the query's head commit, or of the pull request's head when it is
   * null; a fork's branch, named `owner/repository:branch` as `readPullRequestHeads` names it, answers the newest one from that fork instead.
   * It answers no pull request when signed out or when the branch has none.
   */
  public static readonly readBranchPullRequestMethod: string;

  /**
   * The method that takes a `PullRequestDraft` as JSON, opens the pull request on GitHub and answers it as `HostItem` JSON; it fails with
   * `Unauthorized` for any caller but the app's main process acting for a window and when signed out, with `Conflict` when GitHub refuses
   * the pull request (422), such as when one is already open for the branch, and with `InvalidParams` for a repository not on `github.com`.
   */
  public static readonly createPullRequestMethod: string;

  /**
   * `git-github.readAuthorAvatar`: takes an `AuthorQuery` as JSON and answers the author's GitHub picture as `HostAvatar` JSON: for a GitHub
   * no-reply email, the account it names, and signed in, the account GitHub links to the commit; for a repository on a GitHub Enterprise
   * server, signed in there, the account that server links to the commit, read from that server; else none.
   */
  public static readonly readAuthorAvatarMethod: string;

  /**
   * `git-github.readPullRequests`: takes a `RepositoryQuery` as JSON and answers the repository's open pull requests as `HostPullRequestList` JSON,
   * the most recently updated first, each with its approving reviewers, the check runs on its head commit and its head branch; without an account
   * on the repository's host, `github.com` or a GitHub Enterprise server, the signed-out list, and for a path that isn't GitHub's, none.
   */
  public static readonly readPullRequestsMethod: string;

  /**
   * `git-github.readPullRequestHeads`: takes a `PullRequestHeadsQuery` as JSON and answers that page of the repository's open pull requests as
   * `HostPullRequestHeads` JSON, the most recently updated first, at most 100 and whether there may be more, each with its title, web page, head and
   * base branch, and head commit but no approvals or checks, and the repository's default branch when there is one of them, from one request. A head
   * in a fork is named `owner/repository:branch`, and `ghost:branch` when the fork is gone, so it never matches a branch of the repository itself.
   * It reads with an account on the repository's host, `github.com` or a GitHub Enterprise server, which each row's reference then names as its
   * place; without an account there it answers the signed-out list, for a path that isn't GitHub's, none, and for a repository the host doesn't
   * show, the list with `isVisible` false. A pull request updated between the reads of two pages can be on both or on neither.
   */
  public static readonly readPullRequestHeadsMethod: string;

  /**
   * `git-github.readPullRequestCommitIds`: takes a pull request's `HostReference` as JSON and answers the ids of the commits it holds as
   * `HostPullRequestCommitIds` JSON, the oldest first, from one request for one page of 100. A full page may have more after it, so 100 commits or
   * more answer `HostPullRequestCommitIds.unknown()`, as does a pull request GitHub doesn't show, another host, or no account on the reference's host.
   */
  public static readonly readPullRequestCommitIdsMethod: string;

  /**
   * `git-github.readRepositoryOrigin`: takes a `RepositoryQuery` as JSON and answers, as `HostRepositoryOrigin` JSON, the repository's
   * `owner/repository` path as GitHub names it today and that of the repository it was forked from directly, null when it isn't a fork, from one
   * request. It answers `HostRepositoryOrigin.unknown()` without an account on the repository's host, `github.com` or a GitHub Enterprise server,
   * for a path that isn't GitHub's, for a repository the host doesn't show, and for a fork whose original repository it doesn't name.
   */
  public static readonly readRepositoryOriginMethod: string;

  /**
   * `git-github.readPullRequestBatch`: takes a `PullRequestBatchQuery` as JSON and answers its pull requests with their checks and review decisions as
   * `HostPullRequestBatch` JSON, one entry for each reference and branch, in the query's order. It asks GitHub's GraphQL API with the account chosen for each
   * repository: one request for each account, one more when the query has branches, and one more for each further 100 checks of a commit. A branch
   * answers the newest pull request from that branch in the repository itself, not one from a fork. While 100 newer ones of forks hide it, one more
   * request looks further, and after 1,000 the branch answers `Unavailable`. Nothing is kept, so every call asks GitHub. It reads
   * only `github.com`: a pull request on another host, a GitHub Enterprise server among them, answers `OtherHost`. The call fails as a whole only when
   * every account it asked with failed.
   */
  public static readonly readPullRequestBatchMethod: string;

  /**
   * `git-github.readReferences`: takes a `HostReferenceList` as JSON and answers those issues and pull requests as `HostItemList` JSON, in the list's order,
   * from one request to GitHub's GraphQL API for each account and each 50 of them, on `github.com` or a GitHub Enterprise server. It leaves out each one it
   * can't read, such as one GitHub doesn't show, and asks nothing for an account whose limit is nearly used up. An author comes without a picture. Nothing is kept,
   * so every call asks GitHub. The call fails only when every account it asked with failed.
   */
  public static readonly readReferencesMethod: string;

  /**
   * `git-github.readReviewRequests`: takes a `RepositoryQuery` as JSON and answers the open pull requests on that repository that ask the signed-in
   * person for a review, their own or one of their teams', as `HostReviewRequestList` JSON, the newest first. It reads one search of the account's
   * review requests at most once a minute and shares it out by repository, so `hasMore` says the account's search was cut; signed out, the signed-out
   * list, and for a repository not on `github.com`, none.
   */
  public static readonly readReviewRequestsMethod: string;

  /**
   * `git-github.readRepositories`: takes a `RepositoryListQuery` as JSON and answers the repositories that account owns, collaborates on or
   * reaches through its organizations, on the host it signed in to, as `HostRepositoryList` JSON, the most recently pushed first: at most 300, with
   * `hasMore` when GitHub may have more. The module reuses its answer for a minute; a fresh query asks GitHub again, which confirms or replaces
   * it. For an account that isn't signed in, the signed-out list, having asked the host nothing.
   */
  public static readonly readRepositoriesMethod: string;

  /**
   * `git-github.searchRepositories`: takes a `RepositorySearch` as JSON and answers the repositories that account can clone, as
   * `readRepositoriesMethod` lists them, whose name holds the search's text, ignoring case, as `HostRepositoryList` JSON: it reads up to 1,000 of
   * them, most recently pushed first, and answers at most 300 matches, with `hasMore` when it stopped before the account's last. For an account
   * that isn't signed in, the signed-out list, having asked the host nothing.
   */
  public static readonly searchRepositoriesMethod: string;

  /**
   * `git-github.readCommitComments`: takes a `CommitQuery` as JSON and answers the review comments on that commit as `HostCommitComments` JSON: the
   * commit's own comments and, in the pull request that brought it in, chosen as `readCommitPullRequest` chooses it, the review comments made on it,
   * one page of 100 of each, and the page that shows them, kept only when it is an https page on `github.com`. Signed out, for a repository not on
   * `github.com`, or with no comments, none.
   */
  public static readonly readCommitCommentsMethod: string;

  /**
   * `git-github.readRun`: takes a `HostActivityReference` of kind `Run` as JSON and answers the GitHub Actions run as `HostRun` JSON: its workflow's
   * name, its state, its page, who started it with their avatar, its branch and commit, when it started and finished, and how many of its jobs
   * failed and passed, from every page of its jobs. Signed out, for another host, or for a run GitHub can't show, `null`; a 401 signs out
   * with `Revoked` and fails with `Unauthorized`.
   */
  public static readonly readRunMethod: string;

  /**
   * `git-github.readRunDetail`: takes a `HostActivityReference` of kind `Run` as JSON and answers the GitHub Actions run as `HostRunDetail` JSON: the
   * run as `readRun` answers it, its title, number and attempt, what started it, its pull request when GitHub names exactly one of the run's own
   * repository, and every job of its newest attempt with its steps. Each call asks GitHub again, so a page can follow a run that goes on, and an
   * answer GitHub says hasn't changed costs nothing of the account's limit. The run is changeable when the account may push to the repository and it isn't
   * archived. A job that has ended leaves no step running or waiting: one it was
   * running counts as cancelled, one it never reached as skipped. It answers `null` and fails as `readRun` does.
   */
  public static readonly readRunDetailMethod: string;

  /**
   * `git-github.readStepLog`: takes a `StepLogQuery` as JSON and answers the log of a GitHub Actions step as `HostStepLog` JSON. GitHub gives a
   * step's log only once the step has ended, so a running step's is `Missing`, as is one GitHub no longer keeps. Of a log over 4 MiB the last 4 MiB
   * are read, as `End`, or it is `TooLarge` when the server doesn't give a log's end. GitHub sends a log on to a storage server: the module goes
   * there only over https, only to the ones GitHub documents, and without the account's token; any other, and every log of a GitHub Enterprise
   * server, is `Elsewhere`. The module keeps no log and writes neither it nor its address to a log file. Signed out, or for another host, `null`; it
   * fails as `readRun` does.
   */
  public static readonly readStepLogMethod: string;

  /**
   * `git-github.changeRun`: takes a `RunActionRequest` as JSON, asks GitHub to run a GitHub Actions run again or to cancel it, and answers a
   * `RunActionAnswer` as JSON. It fails with `Unauthorized` for any caller but the app's main process acting for a window. It reads the run again
   * first, and sends nothing, as `Changed`, when the run has another attempt, has ended where the person wants to cancel it or goes on where they
   * want to run it again, or doesn't have the job in that attempt. The request is sent once and never repeated, so a lost answer is `Unanswered`. `Refused` carries
   * GitHub's reason in at most 300 characters, or null when GitHub only says that it finds nothing. Signed out, for another host, or for a run GitHub
   * can't show, `null`. It fails as `readRun` does only when GitHub didn't take the request.
   */
  public static readonly changeRunMethod: string;

  /**
   * `git-github.readPullRequestActions`: takes a pull request's `HostReference` as JSON and answers what the signed-in account may do with it as
   * `PullRequestActions` JSON. Each call asks GitHub again. Reviewing and merging take the right to write to a repository that isn't archived. The
   * unmet rules come from the base branch's rulesets and its protection rule: each required check that failed, runs or hasn't reported, a missing
   * approval, requested changes, open threads and a branch behind its base. When GitHub blocks the merge and none of these is unmet, or the branch has a
   * rule this method can't check, such as signed commits, `Other` stands in the list too. While GitHub still works out whether the pull request can
   * merge, the merge is blocked as `NotKnown`. Signed out, for another host, or for a pull request GitHub can't show, `null`; a 401 signs out with
   * `Revoked` and fails with `Unauthorized`.
   */
  public static readonly readPullRequestActionsMethod: string;

  /**
   * `git-github.changePullRequest`: takes a `PullRequestActionRequest` as JSON, asks GitHub to approve, to request changes, to merge or to close, and
   * answers a `PullRequestActionAnswer` as JSON. It fails with `Unauthorized` for any caller but the app's main process acting for a window. It reads
   * what the account may do again first, and sends nothing when the head commit isn't the one the person saw or the action isn't allowed any more, as
   * `Changed`, or when a merge would skip a rule the person didn't agree to skip, as `RulesChanged`, also when GitHub would let the account through.
   * The request is sent once and never repeated, so a lost answer is `Unanswered`. `Refused` carries GitHub's reason in at most 300 characters, or null
   * when GitHub only says that it finds nothing. Signed out, for another host, or for a pull request GitHub can't show, `null`. It fails as
   * `readPullRequestActions` does only when GitHub didn't take the request.
   */
  public static readonly changePullRequestMethod: string;

  /**
   * `git-github.readCommit`: takes a `HostActivityReference` of kind `Commit` as JSON and answers the commit as `HostCommit` JSON: its full hash,
   * its message's first line, its page, its author with their avatar, or the name its commit carries when GitHub knows no account for them, when
   * it was authored, and its added and deleted lines and changed files, the files left uncounted when GitHub's list of them is full, at 300.
   * Signed out, for another host, or for a commit GitHub can't show, `null`; a 401 signs out with `Revoked` and fails with `Unauthorized`.
   */
  public static readonly readCommitMethod: string;

  /**
   * `git-github.readBranch`: takes a `HostActivityReference` of kind `Branch` as JSON and answers the branch as `HostBranch` JSON: its page, its
   * latest commit's full hash, message's first line, author with their avatar, or the name the commit carries when GitHub knows no account for
   * them, and time, and its newest open pull request in the same repository, or none. Signed out, for another host, or when GitHub has no branch
   * of that very name, as for a deleted or renamed one, a tag or a branch's folder, `null`; a 401 signs out with `Revoked` and fails with
   * `Unauthorized`.
   */
  public static readonly readBranchMethod: string;

  /**
   * `git-github.readPullRequest`: takes a `HostReference` as JSON and answers its pull request as `HostPullRequest` JSON: the pull request, its
   * description, its commit count, its reviewers by their latest review, the check runs on its head as builds, and whether it conflicts with its base;
   * no policies or work items, which GitHub doesn't have. Signed out, for another host, or for a pull request GitHub can't show, `null`.
   */
  public static readonly readPullRequestMethod: string;

  /**
   * `git-github.readPullRequestThreads`: takes a `HostReference` as JSON and answers its comments as `HostPullRequestThreads` JSON, the threads oldest
   * first: each conversation comment its own thread with no path, and each review comment with its replies a thread on its file and line, with no
   * state, since GitHub's REST API keeps none; the newest 100 of each kind, with `hasMore` when there are older ones. Signed out, for another host, or
   * for a pull request GitHub can't show, no threads.
   */
  public static readonly readPullRequestThreadsMethod: string;

  /**
   * `git-github.readCommitPullRequest`: takes a `CommitQuery` as JSON and answers the pull request that brought the commit in as `BranchPullRequest`
   * JSON, as the branch read does: of the pull requests GitHub associates with the commit, one page of 100, the one merged into the repository's
   * default branch, else the first GitHub lists, with the check runs on its head and its review decision. Signed out, for a repository not on
   * `github.com`, or when no pull request holds the commit, no pull request.
   */
  public static readonly readCommitPullRequestMethod: string;

  /**
   * `git-github.followPullRequests`: takes a `PullRequestFollow` as JSON, from a window only, and follows its `github.com` pull requests with GitHub Event
   * Streams, at most 50 at a time for all windows, the first of each view before the others. Answers those that are live as `HostReferenceList` JSON:
   * none at first, and none for an account GitHub hasn't given access to the preview, over GitHub's limit, without a connection, or on a GitHub
   * Enterprise server. A view reads those that aren't live on a timer, and a pull request it adds once.
   *
   * @example
   * ```ts
   * import type { IWindowPartContext } from "@noldova/desktop.window";
   * import { GitHubNames } from "@noldova/git.github.protocol";
   * import { HostReference, HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";
   *
   * export async function followAsync(context: IWindowPartContext): Promise<HostReferenceList> {
   *   const follow = new PullRequestFollow("work-panel", [new HostReference(GitHubNames.moduleId, "team", "repo", 7)]);
   *   return HostReferenceList.fromJson(await context.requestAsync(GitHubNames.followPullRequestsMethod, follow.toJson()));
   * }
   * ```
   */
  public static readonly followPullRequestsMethod: string;

  /**
   * `git-github.readAccounts`: answers every GitHub account kept on this computer as `HostAccountList` JSON, the first account first.
   * The sign-in methods take nothing for the first account, or `AccountQuery` JSON for another.
   */
  public static readonly readAccountsMethod: string;

  /**
   * `git-github.addAccount`: starts a device-code sign-in for a new account and answers it as `HostAccountEntry` JSON.
   */
  public static readonly addAccountMethod: string;

  /**
   * `git-github.signInWithToken`: only from a window, takes `{ "host": string, "token": string }`, a GitHub Enterprise server's name and a personal
   * access token the person pasted, reads the token's user from that server, keeps it on this computer as a new account and answers it as
   * `HostAccountEntry` JSON whose `place` is the server. A server's name that isn't one, or github.com, fails as `InvalidParams`; a token the
   * server refuses, or one without the `repo` scope, fails as `Unauthorized` with a message naming the scope; a server it can't reach, or a call
   * made while the accounts kept on this computer aren't read, fails as `Unavailable`. An account already kept on that server is answered signed
   * out with `AlreadyKept` once its new token is forgotten, and isn't kept.
   */
  public static readonly signInWithTokenMethod: string;

  /**
   * `git-github.readRepositoryAccount`: takes a `RepositoryQuery` as JSON and answers the account the module reads the repository with as
   * `RepositoryAccount` JSON: the signed-in account whose login is the user name in the remote's address, once a window sent its folder with
   * `git-github.useFolder`; else the one the person chose for it; else the first signed-in account that can read it; else the first signed-in account.
   */
  public static readonly readRepositoryAccountMethod: string;

  /**
   * `git-github.pickAccount`: takes an `AccountPick` as JSON, remembers the account for the repository on this computer, at most 200 repositories,
   * and answers the account the module now reads it with as `RepositoryAccount` JSON.
   */
  public static readonly pickAccountMethod: string;

  /**
   * `git-github.useFolder`: takes a `FolderQuery` as JSON, reads that folder's remote through the Git module in the main process, keeps the user
   * name in its address for the remote's host and path while the app runs, never in a window or a log, and answers the account the module now
   * reads the repository with as `RepositoryAccount` JSON; for a remote that isn't on a host and path, no account.
   */
  public static readonly useFolderMethod: string;

  /**
   * `git-github.access`: the service the GitHub runtime part publishes as an `IGitHubAccess`, through which another module's runtime part,
   * such as an app's for GitHub's own MCP server, reads the signed-in token.
   */
  public static readonly accessService: string;

  /**
   * `git-github.references`: the service the GitHub runtime part publishes as an `IGitHubReferences`, through which another module's runtime part
   * reads one issue or pull request without a token.
   */
  public static readonly referencesService: string;

  /**
   * `git-github.repositoryEvents`: the service the GitHub runtime part publishes as an `IGitHubRepositoryEvents`, through which another module's
   * runtime part reads what happened in a repository since a time without a token.
   */
  public static readonly repositoryEventsService: string;

  /**
   * The event that carries the sign-in as `HostSignIn` JSON each time it changes.
   *
   * @example
   * ```ts
   * import type { IWindowPartContext } from "@noldova/desktop.window";
   * import { GitHubNames } from "@noldova/git.github.protocol";
   *
   * export function followSignIn(context: IWindowPartContext): () => void {
   *   return context.onEvent(GitHubNames.signInChangedEvent, t => console.log(t));
   * }
   * ```
   */
  public static readonly signInChangedEvent: string;

  /**
   * `git-github.accountsChanged`: carries every account as `HostAccountList` JSON each time one is added, signs in, signs out or leaves.
   *
   * @example
   * ```ts
   * import type { IWindowPartContext } from "@noldova/desktop.window";
   * import { GitHubNames } from "@noldova/git.github.protocol";
   *
   * export function followAccounts(context: IWindowPartContext): () => void {
   *   return context.onEvent(GitHubNames.accountsChangedEvent, t => console.log(t));
   * }
   * ```
   */
  public static readonly accountsChangedEvent: string;

  /**
   * `git-github.pullRequestsChanged`: carries the pull requests a window follows that may have changed, as `HostReferenceList` JSON, to that window only:
   * at most a second after a push, a review, a change of state, a merge conflict or a completed check suite, and within 10 seconds of each new
   * connection, since GitHub doesn't send what happened without one. The next read of any of them asks GitHub again. A check that starts or runs on, a
   * commit status, a comment in the conversation and a new pull request bring no event.
   */
  public static readonly pullRequestsChangedEvent: string;

  /**
   * `git-github.livePullRequestsChanged`: carries every pull request a window follows that is live, as `HostReferenceList` JSON, to that window only, within
   * 10 seconds of a change. One whose connection breaks stays live for 10 seconds, so a short break shows nowhere.
   */
  public static readonly livePullRequestsChangedEvent: string;

  /**
   * `git_github_read`: the agent tool that reads an issue or pull request on github.com by `owner`, `repository` and `number`, and answers
   * its `HostItem` JSON as untrusted text from `https://github.com`; it fails as `Unavailable` with the module code `git-github.signedOut`
   * when signed out and `git-github.notFound` when GitHub has no such item the account can see.
   */
  public static readonly readTool: string;

  /**
   * `git_github_pr_checks`: the agent tool that reads, for the branch checked out in the repository of the session's `git.folder`, its newest
   * pull request on github.com, the check runs of its HEAD commit and where its review stands, and answers the `BranchPullRequest` JSON as untrusted text from
   * `https://github.com`.
   */
  public static readonly prChecksTool: string;

  /**
   * `git_github_pr_create`: the agent tool that opens a pull request on github.com from the branch checked out in the repository of the
   * session's `git.folder` into `base`, with `title`, `body` and `draft`, after the person allows the permission request
   * `git-github.createPullRequest` for that repository, and answers the opened pull request's `HostItem` JSON.
   */
  public static readonly prCreateTool: string;

  /**
   * GitHub's page where the person reviews or revokes the access they gave Noldova's OAuth app.
   */
  public static readonly manageAccessUrl: string;

  /**
   * What the module does today, so a window shows only that: sign-in, reading an item and a branch's pull request with its checks, opening
   * a pull request, showing commit authors' pictures and listing a repository's open pull requests.
   */
  public static readonly capabilities: HostCapabilities;
}

/**
 * The answer of `IGitHubAccess.accessAsync` and `accessForAsync` while signed in: the token the sign-in holds, the account's login and its host.
 * It holds no `reason`, so a module that takes only types from this package tells it from a `GitHubAccessRefusal` by `"token" in answer`.
 *
 * @example
 * ```ts
 * import { GitHubAccessGrant } from "@noldova/git.github.protocol";
 *
 * export function grantOf(token: string): GitHubAccessGrant {
 *   return new GitHubAccessGrant(token, "example-user");
 * }
 * ```
 */
export declare class GitHubAccessGrant {
  /**
   * The signed-in token, passed only to GitHub and never logged or shown.
   */
  public readonly token: string;

  /**
   * The signed-in account's login.
   */
  public readonly login: string;

  /**
   * The host the account signs in to, `github.com` unless it is a GitHub Enterprise server's.
   */
  public readonly host: string;

  /**
   * Holds a token with its account's login and host.
   *
   * @param token The signed-in token.
   * @param login The signed-in account's login.
   * @param host The host the account signs in to, `github.com` by default.
   *
   * @example
   * ```ts
   * import { GitHubAccessGrant } from "@noldova/git.github.protocol";
   *
   * export function loginOf(token: string): string {
   *   return new GitHubAccessGrant(token, "example-user").login;
   * }
   * ```
   */
  public constructor(token: string, login: string, host?: string);
}

/**
 * The repository `IGitHubAccess.accessForAsync` answers for: its host and path, and, when the caller has one, the folder of a checkout of it and the
 * name of that checkout's remote.
 *
 * @example
 * ```ts
 * import { GitHubAccessQuery } from "@noldova/git.github.protocol";
 *
 * export function queryOf(folder: string): GitHubAccessQuery {
 *   return new GitHubAccessQuery("github.com", "octocat/hello-world", folder);
 * }
 * ```
 */
export declare class GitHubAccessQuery {
  /**
   * The repository's host, such as `github.com`.
   */
  public readonly host: string;

  /**
   * The repository's path, such as `octocat/hello-world`.
   */
  public readonly path: string;

  /**
   * The absolute folder of a checkout of the repository, or null for none.
   */
  public readonly folder: string | null;

  /**
   * The name of the checkout's remote, or null for `origin`.
   */
  public readonly remote: string | null;

  /**
   * Makes the query from its parts.
   *
   * @param host The repository's host.
   * @param path The repository's path.
   * @param folder The absolute folder of a checkout of it, or null, the default, for none.
   * @param remote The name of the checkout's remote, or null, the default, for `origin`.
   *
   * @example
   * ```ts
   * import { GitHubAccessQuery } from "@noldova/git.github.protocol";
   *
   * export function pathOf(): string {
   *   return new GitHubAccessQuery("github.com", "octocat/hello-world").path;
   * }
   * ```
   */
  public constructor(host: string, path: string, folder?: string | null, remote?: string | null);
}

/**
 * The answer of `IGitHubAccess.accessAsync` when there is no token: a sentence saying why, for the person.
 * It holds no `token`, so `"token" in answer` is false for it.
 *
 * @example
 * ```ts
 * import { GitHubAccessRefusal } from "@noldova/git.github.protocol";
 *
 * export function refusalOf(reason: string): GitHubAccessRefusal {
 *   return new GitHubAccessRefusal(reason);
 * }
 * ```
 */
export declare class GitHubAccessRefusal {
  /**
   * Why there is no token: signed out, the kept sign-in unreadable, or a sign-in still waiting for its code.
   */
  public readonly reason: string;

  /**
   * Holds why there is no token.
   *
   * @param reason The sentence that says why.
   *
   * @example
   * ```ts
   * import { GitHubAccessRefusal } from "@noldova/git.github.protocol";
   *
   * export function signedOutReason(): string {
   *   return new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.").reason;
   * }
   * ```
   */
  public constructor(reason: string);
}

/**
 * The GitHub sign-in's token for another module's runtime part, published as `git-github.access`. It
 * answers the token an account holds with the account's login, or why there is none: signed out, the kept sign-in unreadable, or a sign-in
 * still waiting for its code; only a module that names `git-github` as a dependency or an optional dependency can find it.
 * The person may keep several accounts: `accessAsync` answers the first, and `accessForAsync` the one the module reads a repository with.
 * The token is never logged or shown; a module that reads it passes it only to GitHub, keeps it in memory only for that request, and reads it
 * again for the next one, so signing out stops the next request. A module that names `git-github` as an optional dependency finds it with
 * `context.findService` and a guard of its own, since it takes only types from this package.
 *
 * @example
 * ```ts
 * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
 * import { GitHubNames, type IGitHubAccess } from "@noldova/git.github.protocol";
 *
 * const isAccess = (t: object): t is IGitHubAccess => "accessAsync" in t && typeof t.accessAsync === "function";
 *
 * export async function readTokenAsync(context: IRuntimePartContext, signal: AbortSignal): Promise<string | null> {
 *   const answer = await context.findService(GitHubNames.accessService, isAccess)?.accessAsync(signal);
 *   return answer !== undefined && "token" in answer ? answer.token : null;
 * }
 * ```
 */
export interface IGitHubAccess {
  /**
   * Answers the first account's token and login as a `GitHubAccessGrant`, or why there is none as a `GitHubAccessRefusal`.
   * While the system's keyring hasn't answered yet, it waits for it, at most three seconds, and then says so in the refusal.
   *
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   */
  accessAsync(signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal>;

  /**
   * Answers the token and login of the account the module reads the repository with, as a `GitHubAccessGrant`: the signed-in account whose login
   * is the user name in the repository's remote address, else the one the person chose for it, else the only one, else the first signed-in account
   * that can read it, else the first signed-in account. With none signed in, it answers why, as `accessAsync` does for the first account,
   * having waited for the system's keyring as it does.
   * Given the folder of a checkout, it first reads the user name in that folder's remote, so the name counts on the first call, for that call only,
   * and never replaces the name the module's window read; without one, the name counts only once the module's window reads that repository's
   * remote.
   * A repository on any host but github.com, such as a GitHub Enterprise server, is refused with why, since other modules aren't given such a
   * server's tokens yet.
   *
   * @param repository The repository, as a `GitHubAccessQuery`: its host and path, and, optionally, the absolute folder of a checkout of it and the
   * name of its remote, `origin` by default. A folder whose remote isn't on that host and path, that has no remote of that name, or that Git can't
   * read, such as one that is missing or isn't a repository, adds nothing; the user name never leaves the module.
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   * @example
   * ```ts
   * import { GitHubAccessQuery, type IGitHubAccess } from "@noldova/git.github.protocol";
   *
   * export async function loginForAsync(access: IGitHubAccess, signal: AbortSignal): Promise<string | null> {
   *   const answer = await access.accessForAsync(new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/kim/hello-world"), signal);
   *   return "login" in answer ? answer.login : null;
   * }
   * ```
   */
  accessForAsync(repository: GitHubAccessQuery, signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal>;
}

/**
 * Reads one issue or pull request for another module's runtime part, and says whether a repository can be read, published as `git-github.references`.
 * It reads with the account the module reads that repository with, on GitHub and on a GitHub Enterprise server the person signed in to, and never
 * gives out a token. Only a module that names `git-github` as a dependency or an optional dependency can find it, with `context.findService` and a
 * guard of its own, since it takes only types from this package.
 *
 * @example
 * ```ts
 * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
 * import { GitHubNames, type IGitHubReferences } from "@noldova/git.github.protocol";
 *
 * const isReferences = (t: object): t is IGitHubReferences => "readAsync" in t && typeof t.readAsync === "function";
 *
 * export async function readTitleAsync(context: IRuntimePartContext, signal: AbortSignal): Promise<string | null> {
 *   const item = await context.findService(GitHubNames.referencesService, isReferences)?.readAsync("github.com", "octocat/hello-world", 1, signal);
 *   return item?.title ?? null;
 * }
 * ```
 */
export interface IGitHubReferences {
  /**
   * Reads the issue or pull request with this number, without its author's picture.
   *
   * `null` says only that GitHub answered "not found". GitHub answers so too for a repository the account can't read; `canReadAsync` tells the two apart.
   *
   * @param host The repository's host, such as `github.com`. A host nobody is signed in to is never asked.
   * @param path The repository's path on it, its owner and name.
   * @param number The issue's or pull request's number.
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   * @returns The item, or `null` when GitHub answered that it has none the account can see.
   * @throws {MethodFailureException} Rejected with the reason when nobody is signed in to the host, when the kept sign-in can't be read, when the system's
   * keyring hasn't answered for every account after three seconds and nothing was found, when the path is no owner and name, and when GitHub can't be
   * reached or refuses the request.
   */
  readAsync(host: string, path: string, number: number, signal: AbortSignal): Promise<HostItem | null>;

  /**
   * Says whether the account the module reads this repository with can read it. After `readAsync` answered `null`, `true` means that the repository has
   * no such issue the account can see, and `false` that GitHub shows the account no such repository: it isn't there, or it is private.
   *
   * @param host The repository's host, such as `github.com`. A host nobody is signed in to is never asked.
   * @param path The repository's path on it, its owner and name.
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   * @returns `true` when GitHub showed the repository, `false` when it answered "not found".
   * @throws {MethodFailureException} Rejected with the reason in the same cases as `readAsync`.
   */
  canReadAsync(host: string, path: string, signal: AbortSignal): Promise<boolean>;
}

/**
 * Reads what happened in a repository since the last read for another module's runtime part, published as `git-github.repositoryEvents`: issues and pull requests
 * opened, comments made, and pull requests whose checks ended. It answers which one, the id of the person who caused it and whether they can write to the
 * repository, never a title, a text or a name, and never gives out a token. Only a module that names `git-github` as a dependency or an optional dependency can
 * find it, with `context.findService` and a guard of its own, since it takes only types from this package.
 *
 * @example
 * ```ts
 * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
 * import { GitHubNames, type IGitHubRepositoryEvents } from "@noldova/git.github.protocol";
 *
 * const isEvents = (t: object): t is IGitHubRepositoryEvents => "readAsync" in t && typeof t.readAsync === "function";
 *
 * export async function readOpenedAsync(context: IRuntimePartContext, since: string | null, signal: AbortSignal): Promise<readonly number[]> {
 *   const events = await context.findService(GitHubNames.repositoryEventsService, isEvents)?.readAsync("github.com", "octocat/hello-world", "IssueOpened",
 *     since, signal);
 *   return events?.rows.filter(t => t.canWrite).map(t => t.number) ?? [];
 * }
 * ```
 */
export interface IGitHubRepositoryEvents {
  /**
   * Waits until every sign-in kept on this computer has been read, or couldn't be, for as long as the system's keyring takes to answer. The other two calls
   * wait only a few seconds for it and then reject, so a module that asks by itself, such as right after the app's start, waits here first. It says nothing of
   * how the reading went: the next call does, when a sign-in it needs can't be read.
   *
   * @param signal Ends the wait: an aborted signal rejects with its reason.
   * @returns Ends once nothing is left to read, at once when that was so before, and also when the GitHub module stops.
   * @example
   * ```ts
   * import type { IGitHubRepositoryEvents } from "@noldova/git.github.protocol";
   *
   * export async function readPlaceAsync(events: IGitHubRepositoryEvents, signal: AbortSignal): Promise<string | null> {
   *   await events.waitForSignInsAsync(signal);
   *   return (await events.readAsync("github.com", "octocat/hello-world", "IssueOpened", null, signal)).until;
   * }
   * ```
   */
  waitForSignInsAsync(signal: AbortSignal): Promise<void>;

  /**
   * Reads what happened since the last read, at most 100 events of it, the oldest first; the next read answers the rest. Each event is answered once, also
   * when several have the same time. An opened item or a comment that GitHub shows late is answered while fewer than 150 newer ones were answered before it.
   *
   * A read asks GitHub at most 200 times, redirects and the choice of the account included.
   *
   * For checks it reads the check runs and the commit statuses of open pull requests, in the order the pull requests were opened; a commit status that failed
   * or broke is a failed check. A failed result waits only until all check runs have ended, a passed one until all commit statuses have too. Each comes once
   * for a commit, and again once a check run ran again, a passed one also once a read saw a failure in between, and a failed one once a read saw none. With
   * too many of them for one read, the next goes on with the others, so only the results within one answer are ordered by time: a later answer can hold an
   * older one. A pull request whose checks GitHub doesn't answer in full, or that has more of them than about 1,000, waits until its turn comes again. Whether
   * a person can write is asked of GitHub again for each answer that holds events, and only when the signed-in account can write itself; otherwise `canWrite`
   * is false. While GitHub's request limit is nearly used up, or once it gets so during a read, the events wait for a later read, and a first read rejects
   * with when to ask again.
   *
   * @param host The repository's host, such as `github.com`. A host nobody is signed in to is never asked.
   * @param path The repository's path on it, its owner and name.
   * @param kind What happened.
   * @param since The `until` of the read before for the same repository and kind, unchanged, or null for a first read, which answers no event but the place
   * to go on from. When it belongs to another repository, such as a new one at the old address, when more than about 1,000 events were missed, or when it
   * would get longer than a place can be, after about 2,000 results of checks, the answer starts over with `isRestarted`, the reason in `restart`, and no
   * events. So it does for a place of another account than the one that reads the repository now, and for a text that is no place. A renamed repository goes
   * on, and so does, once, a place kept from before places named their account, for the account that reads it then.
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   * @returns The events; `HostRepositoryEvents.signedOut()` without an account on the host, and `unseen()` for a repository GitHub doesn't show it.
   * @throws {MethodFailureException} Rejected with the reason when a kept sign-in can't be read, or isn't read yet, that may be the repository's account,
   * and when GitHub can't be reached or refuses the request, or while its request limit is nearly used up for a first read, a place that names no account or a text that is no place; the same `since` then
   * answers the same events later.
   */
  readAsync(host: string, path: string, kind: RepositoryEventKind, since: string | null, signal: AbortSignal): Promise<HostRepositoryEvents>;

  /**
   * Asks GitHub anew who of some people can write to a repository now, such as just before acting on events read a while ago. It first makes sure that the
   * address still leads to the same repository and that the same account reads it, and asks about people by their ids, so a login that changed hands never
   * speaks for the person who had it.
   *
   * It answers for everybody or rejects. A bot, an app or an organization never counts as one who can write, and somebody of whom GitHub doesn't say what they
   * are rejects the call. A person GitHub doesn't know any more can't write, and nobody can as far as an account knows that can't write itself.
   *
   * @param host The repository's host, such as `github.com`. A host nobody is signed in to is never asked.
   * @param path The repository's path on it, its owner and name.
   * @param repositoryId The `repositoryId` of the read that answered the events.
   * @param accountId The `accountId` of that read.
   * @param actorIds The people's ids, as the events' `actorId` gives them: 1 to 40 different ones.
   * @param signal Withdraws the call: an aborted signal rejects with its reason.
   * @returns What the check found out, and the ids of those who can write.
   * @throws {MethodFailureException} Rejected with the reason when there are no ids, over 40, the same one twice or one that is no GitHub id; when a kept
   * sign-in can't be read, or isn't read yet, that may be the repository's account; when GitHub can't be reached or refuses the request; when somebody's login, the repository at the address, its account or that account's right to push changes during the check; and while GitHub's
   * request limit is nearly used up, with when to ask again.
   * @example
   * ```ts
   * import type { IGitHubRepositoryEvents } from "@noldova/git.github.protocol";
   *
   * export async function canStillWriteAsync(events: IGitHubRepositoryEvents, repositoryId: string, accountId: string, actorId: string,
   *   signal: AbortSignal): Promise<boolean> {
   *   const check = await events.checkActorsAsync("github.com", "octocat/hello-world", repositoryId, accountId, [actorId], signal);
   *   return check.state === "Checked" && check.writerIds.includes(actorId);
   * }
   * ```
   */
  checkActorsAsync(host: string, path: string, repositoryId: string, accountId: string, actorIds: readonly string[], signal: AbortSignal): Promise<HostActorsCheck>;
}
