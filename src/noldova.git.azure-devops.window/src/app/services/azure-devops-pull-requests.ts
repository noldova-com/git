/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, RuntimeRequestException, WindowException } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { BranchPullRequest, BranchQuery, CheckState, CommitQuery, type HostAccountList, HostCommitComments, type HostItem, type HostPullRequestHead, HostPullRequestHeads,
  HostPullRequestList, type HostPullRequestRow, type HostReference,
  type HostReviewRequest, HostReviewRequestList, HostSignIn, ReferenceState, RepositoryQuery, ReviewDecision, SignInState } from "@noldova/git.hosting.protocol";
import type { GitRemote } from "@noldova/git.protocol";
import { GitBranchPullRequest, GitCommitComments, GitPullRequestList, GitPullRequestRow, GitPullRequestsState, GitPullRequestState, type IGitPullRequests } from "@noldova/git.window";

import type { IRemotePlace } from "../interfaces/i-remote-place.ts";
import { AzureDevOpsRemote } from "../models/azure-devops-remote.ts";
import { PullRequestClone } from "../models/pull-request-clone.ts";
import { PullRequestDocument } from "../models/pull-request-document.ts";
import { ReadQueue } from "../models/read-queue.ts";
import { WorkItemsPlace } from "../models/work-items-place.ts";
import { Resources } from "../../resources.ts";
import { AccountEvents } from "./account-events.ts";
import { AzureDevOpsAccountList } from "./azure-devops-account-list.ts";
import { AzureDevOpsReferenceLinks } from "./azure-devops-reference-links.ts";
import { PullRequestPages } from "./pull-request-pages.ts";
import { SignInEvents } from "./sign-in-events.ts";

export class AzureDevOpsPullRequests implements IGitPullRequests {
  private static readonly STATES: Readonly<Record<ReferenceState, GitPullRequestState>> = {
    [ReferenceState.Open]: GitPullRequestState.Open, [ReferenceState.Draft]: GitPullRequestState.Draft, [ReferenceState.Merged]: GitPullRequestState.Merged,
    [ReferenceState.Closed]: GitPullRequestState.Closed, [ReferenceState.ClosedDone]: GitPullRequestState.Closed,
    [ReferenceState.ClosedNotPlanned]: GitPullRequestState.Closed
  };
  private readonly lists: Map<string, WritableSignal<GitPullRequestList | null>> = new Map();
  private readonly queries: Map<string, RepositoryQuery> = new Map();
  private readonly reads: Map<string, number> = new Map();
  private readonly reviews: Map<string, WritableSignal<GitPullRequestList | null>> = new Map();
  private readonly reviewReads: Map<string, number> = new Map();
  private readonly reviewQueries: Map<string, RepositoryQuery> = new Map();
  private readonly branches: Map<string, WritableSignal<GitBranchPullRequest | null>> = new Map();
  private readonly branchQueries: Map<string, BranchQuery> = new Map();
  private readonly commits: Map<string, WritableSignal<GitBranchPullRequest | null>> = new Map();
  private readonly commitQueries: Map<string, [CommitQuery, WritableSignal<GitBranchPullRequest | null>]> = new Map();
  private readonly comments: Map<string, WritableSignal<GitCommitComments | null>> = new Map();
  private readonly commentQueries: Map<string, [CommitQuery, WritableSignal<GitCommitComments | null>]> = new Map();
  private readonly stacks: Map<string, WritableSignal<GitPullRequestList | null>> = new Map();
  private readonly stackQueries: Map<string, [RepositoryQuery, WritableSignal<GitPullRequestList | null>]> = new Map();
  private readonly stackReads: Map<string, number> = new Map();
  private readonly commitReads: Map<string, number> = new Map();
  private readonly commentReads: Map<string, number> = new Map();
  private readonly rereads: ReadQueue = new ReadQueue(Resources.referenceReadLimit);
  private readonly context: IWindowPartContext;
  private readonly remember: (url: string, reference: HostReference) => void;
  private readonly unfollow: () => void;
  private readonly unfollowAccounts: () => void;
  private readonly unfollowLost: () => void;

  public readonly hostName: string = Resources.hostName;
  public readonly signInPage: string = Resources.accountsPage;

  public constructor(context: IWindowPartContext, remember: (url: string, reference: HostReference) => void) {
    this.context = context;
    this.remember = remember;
    this.unfollow = SignInEvents.follow(context, signIn => this.readAgain(signIn.state));
    this.unfollowAccounts = AccountEvents.followOthers(context, () => this.readAll());
    this.unfollowLost = AzureDevOpsAccountList.follow(context, (before, now) => this.forget(before, now));
  }

  public stop(): void {
    this.unfollow();
    this.unfollowAccounts();
    this.unfollowLost();
  }

  public claims(remote: GitRemote): boolean {
    return AzureDevOpsRemote.isAzureDevOps(remote);
  }

  public newPullRequestUrl(remote: GitRemote, source: string, target: string): string | null {
    const place: WorkItemsPlace | null = WorkItemsPlace.ofRemote(remote);
    const repository: string | null = PullRequestClone.repositoryOf(remote);
    return Object.isNull(place) || Object.isNull(repository) ? null : Resources.formatNewPullRequestAddress(place.organization, place.project, repository, source, target);
  }

  public listFor(_folder: string, remote: GitRemote): Signal<GitPullRequestList | null> {
    return this.listOf(AzureDevOpsPullRequests.keyOf(remote));
  }

  public refresh(_folder: string, remote: GitRemote, isQuiet: boolean = false): void {
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path))
      void this.readAsync(new RepositoryQuery(remote.host, path), isQuiet);
  }

  public branchFor(_folder: string, remote: GitRemote, branch: string, headCommit: string | null): Signal<GitBranchPullRequest | null> {
    return AzureDevOpsPullRequests.answerOf(this.branches, AzureDevOpsPullRequests.branchKeyOf(remote, branch, headCommit));
  }

  public refreshBranch(_folder: string, remote: GitRemote, branch: string, headCommit: string | null, isQuiet: boolean = false): void {
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path))
      void this.readBranchAsync(new BranchQuery(remote.host, path, branch, headCommit), isQuiet);
  }

  public stackListFor(_folder: string, remote: GitRemote): Signal<GitPullRequestList | null> {
    const key: string = AzureDevOpsPullRequests.keyOf(remote);
    const known: WritableSignal<GitPullRequestList | null> | undefined = this.stacks.get(key);
    if (!Object.isUndefined(known))
      return known;
    const answer: WritableSignal<GitPullRequestList | null> = signal<GitPullRequestList | null>(null);
    this.stacks.set(key, answer);
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path)) {
      const query: RepositoryQuery = new RepositoryQuery(remote.host, path);
      this.stackQueries.set(key, [query, answer]);
      void this.readStacksAsync(query, key, answer);
    }
    return answer;
  }

  public commitFor(_folder: string, remote: GitRemote, commitId: string): Signal<GitBranchPullRequest | null> {
    const key: string = JSON.stringify([remote.host, remote.path, commitId]);
    const known: WritableSignal<GitBranchPullRequest | null> | undefined = this.commits.get(key);
    if (!Object.isUndefined(known))
      return known;
    const answer: WritableSignal<GitBranchPullRequest | null> = AzureDevOpsPullRequests.answerOf(this.commits, key);
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path)) {
      const query: CommitQuery = new CommitQuery(remote.host, path, commitId);
      this.commitQueries.set(key, [query, answer]);
      void this.readCommitAsync(query, key, answer, AzureDevOpsPullRequests.claim(this.commitReads, key));
    }
    return answer;
  }

  public commentsFor(_folder: string, remote: GitRemote, commitId: string): Signal<GitCommitComments | null> {
    const key: string = JSON.stringify([remote.host, remote.path, commitId]);
    const known: WritableSignal<GitCommitComments | null> | undefined = this.comments.get(key);
    if (!Object.isUndefined(known))
      return known;
    const answer: WritableSignal<GitCommitComments | null> = signal<GitCommitComments | null>(null);
    this.comments.set(key, answer);
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path)) {
      const query: CommitQuery = new CommitQuery(remote.host, path, commitId);
      this.commentQueries.set(key, [query, answer]);
      void this.readCommentsAsync(query, key, answer, AzureDevOpsPullRequests.claim(this.commentReads, key));
    }
    return answer;
  }

  public reviewsFor(remote: GitRemote): Signal<GitPullRequestList | null> {
    return AzureDevOpsPullRequests.listIn(this.reviews, AzureDevOpsPullRequests.keyOf(remote));
  }

  public refreshReviews(remote: GitRemote, isQuiet: boolean = false): void {
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    if (!Object.isNull(remote.host) && !Object.isNull(path))
      void this.readReviewsAsync(new RepositoryQuery(remote.host, path), isQuiet);
  }

  public isShown(_folder: string, row: GitPullRequestRow): boolean {
    return PullRequestPages.isActive(row.key);
  }

  public open(_folder: string, row: GitPullRequestRow): boolean {
    if (Object.isNull(PullRequestDocument.referenceOf(row.key)))
      return false;
    this.context.openDocument(Resources.pullRequestDocument, row.key, Resources.formatDocumentTitle(row.label, row.title));
    return true;
  }

  private readAgain(state: SignInState): void {
    if (state !== SignInState.Waiting)
      this.readAll();
  }

  // Empties the lists read with an account that is gone. Its sign-out has just begun to read each of them again.
  private forget(before: HostAccountList | null, now: HostAccountList): void {
    for (const [lists, queries] of [[this.lists, this.queries], [this.reviews, this.reviewQueries]] as const) {
      for (const [key, query] of queries) {
        if (AzureDevOpsAccountList.hasLost(before, now, AzureDevOpsReferenceLinks.homeAt(query.host, query.path) ?? undefined))
          AzureDevOpsPullRequests.listIn(lists, key).set(GitPullRequestList.reading([]));
      }
    }
  }

  private readAll(): void {
    for (const query of this.queries.values())
      void this.readAsync(query);
    for (const query of this.reviewQueries.values())
      void this.readReviewsAsync(query);
    for (const query of this.branchQueries.values())
      void this.readBranchAsync(query);
    for (const [key, [query, answer]] of this.stackQueries)
      void this.readStacksAsync(query, key, answer);
    for (const [key, [query, answer]] of this.commitQueries) {
      const read: number = AzureDevOpsPullRequests.claim(this.commitReads, key);
      this.rereads.add(() => this.readCommitAsync(query, key, answer, read));
    }
    for (const [key, [query, answer]] of this.commentQueries) {
      const read: number = AzureDevOpsPullRequests.claim(this.commentReads, key);
      this.rereads.add(() => this.readCommentsAsync(query, key, answer, read));
    }
  }

  private listOf(key: string): WritableSignal<GitPullRequestList | null> {
    return AzureDevOpsPullRequests.listIn(this.lists, key);
  }

  private async readReviewsAsync(query: RepositoryQuery, isQuiet: boolean = false): Promise<void> {
    const key: string = AzureDevOpsPullRequests.keyOf(query);
    const list = AzureDevOpsPullRequests.listIn(this.reviews, key);
    this.reviewQueries.set(key, query);
    const read: number = (this.reviewReads.get(key) ?? 0) + 1;
    this.reviewReads.set(key, read);
    if (!isQuiet || Object.isNull(list()))
      list.set(GitPullRequestList.reading(list()?.rows));
    try {
      const answer = HostReviewRequestList.fromJson(await this.context.requestAsync(AzureDevOpsNames.readReviewRequestsMethod, query.toJson()));
      const isNamed: boolean = new Set(answer.rows.map(t => t.account)).size > 1;
      if (this.reviewReads.get(key) === read)
        list.set(answer.isSignedIn ? GitPullRequestList.ready(answer.rows.map(t => this.reviewRowOf(t, isNamed)), answer.hasMore) : this.signedOutList());
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readReviewRequestsMethod, String(error)));
      if (this.reviewReads.get(key) === read && !AzureDevOpsPullRequests.keeps(list(), isQuiet))
        list.set(GitPullRequestList.failed(error instanceof RuntimeRequestException ? error.message : Resources.pullRequestsUnanswered, list()?.rows));
    }
  }

  private signedOutList(): GitPullRequestList {
    return AzureDevOpsAccountList.isRestoring(this.context) ? GitPullRequestList.reading([]) : GitPullRequestList.signedOut();
  }

  private static keeps(shown: GitPullRequestList | GitBranchPullRequest | null, isQuiet: boolean): boolean {
    return isQuiet && shown?.state === GitPullRequestsState.Ready;
  }

  private static listIn(lists: Map<string, WritableSignal<GitPullRequestList | null>>, key: string): WritableSignal<GitPullRequestList | null> {
    let list = lists.get(key);
    if (Object.isUndefined(list)) {
      list = signal<GitPullRequestList | null>(null);
      lists.set(key, list);
    }
    return list;
  }

  private reviewRowOf(request: HostReviewRequest, isNamed: boolean): GitPullRequestRow {
    this.remember(request.url, request.reference);
    return new GitPullRequestRow(PullRequestDocument.instanceOf(request.reference, request.account), Resources.formatPullRequestReference(request.reference.number),
      request.title,
      request.url, request.isDraft, 0, 0, 0, 0, "", null, isNamed ? request.account : null);
  }

  private async readAsync(query: RepositoryQuery, isQuiet: boolean = false): Promise<void> {
    const key: string = AzureDevOpsPullRequests.keyOf(query);
    const list = this.listOf(key);
    this.queries.set(key, query);
    const read: number = (this.reads.get(key) ?? 0) + 1;
    this.reads.set(key, read);
    if (!isQuiet || Object.isNull(list()))
      list.set(GitPullRequestList.reading(list()?.rows));
    try {
      const answer = HostPullRequestList.fromJson(await this.context.requestAsync(AzureDevOpsNames.readPullRequestsMethod, query.toJson()));
      if (this.reads.get(key) === read)
        list.set(answer.isSignedIn ? GitPullRequestList.ready(answer.rows.map(t => this.rowOf(t))) : this.signedOutList());
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readPullRequestsMethod, String(error)));
      if (this.reads.get(key) === read && !AzureDevOpsPullRequests.keeps(list(), isQuiet))
        list.set(GitPullRequestList.failed(error instanceof RuntimeRequestException ? error.message : Resources.pullRequestsUnanswered, list()?.rows));
    }
  }

  private async readBranchAsync(query: BranchQuery, isQuiet: boolean = false): Promise<void> {
    const key: string = AzureDevOpsPullRequests.branchKeyOf(query, query.branch, query.headCommit);
    const answer: WritableSignal<GitBranchPullRequest | null> = AzureDevOpsPullRequests.answerOf(this.branches, key);
    this.branchQueries.set(key, query);
    const read: number = (this.reads.get(key) ?? 0) + 1;
    this.reads.set(key, read);
    if (!isQuiet || Object.isNull(answer()))
      answer.set(GitBranchPullRequest.reading(answer()));
    try {
      const [signIn, found] = await Promise.all([this.context.requestAsync(AzureDevOpsNames.readSignInMethod, null),
        this.context.requestAsync(AzureDevOpsNames.readBranchPullRequestMethod, query.toJson())]);
      const shown: GitBranchPullRequest = this.isSignedIn(query, HostSignIn.fromJson(signIn))
        ? this.branchAnswerOf(BranchPullRequest.fromJson(found), query.branch)
        : AzureDevOpsAccountList.isRestoring(this.context) ? GitBranchPullRequest.reading(null) : GitBranchPullRequest.signedOut();
      if (this.reads.get(key) === read)
        answer.set(shown);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readBranchPullRequestMethod, String(error)));
      if (this.reads.get(key) === read && !AzureDevOpsPullRequests.keeps(answer(), isQuiet))
        answer.set(GitBranchPullRequest.failed(error instanceof RuntimeRequestException ? error.message : Resources.branchPullRequestUnanswered));
    }
  }

  private isSignedIn(query: BranchQuery, first: HostSignIn): boolean {
    const accounts: HostAccountList | null = AzureDevOpsAccountList.of(this.context)();
    if (Object.isNull(accounts))
      return first.state === SignInState.SignedIn;
    const organization: string | null = AzureDevOpsReferenceLinks.homeAt(query.host, query.path);
    const place: string | null = Object.isNull(organization) ? null : Resources.formatPlace(organization);
    return accounts.accounts.some(t => t.signIn.state === SignInState.SignedIn && t.place === place);
  }

  private async readCommitAsync(query: CommitQuery, key: string, answer: WritableSignal<GitBranchPullRequest | null>, read: number): Promise<void> {
    try {
      const found = BranchPullRequest.fromJson(await this.context.requestAsync(AzureDevOpsNames.readCommitPullRequestMethod, query.toJson()));
      if (this.commitReads.get(key) === read)
        answer.set(this.branchAnswerOf(found, ""));
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readCommitPullRequestMethod, String(error)));
      if (this.commitReads.get(key) !== read)
        return;
      this.commits.delete(key);
      this.commitQueries.delete(key);
      answer.set(GitBranchPullRequest.failed(error instanceof RuntimeRequestException ? error.message : Resources.commitPullRequestUnanswered));
    }
  }

  private async readStacksAsync(query: RepositoryQuery, key: string, answer: WritableSignal<GitPullRequestList | null>): Promise<void> {
    const read: number = (this.stackReads.get(key) ?? 0) + 1;
    this.stackReads.set(key, read);
    try {
      const found = HostPullRequestHeads.fromJson(await this.context.requestAsync(AzureDevOpsNames.readPullRequestHeadsMethod, query.toJson()));
      if (this.stackReads.get(key) === read)
        answer.set(found.isSignedIn ? GitPullRequestList.ready(found.rows.map(t => this.headRowOf(t)), found.hasMore) : this.signedOutList());
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readPullRequestHeadsMethod, String(error)));
      if (this.stackReads.get(key) === read) {
        this.stacks.delete(key);
        this.stackQueries.delete(key);
      }
    }
  }

  private async readCommentsAsync(query: CommitQuery, key: string, answer: WritableSignal<GitCommitComments | null>, read: number): Promise<void> {
    try {
      const found = HostCommitComments.fromJson(await this.context.requestAsync(AzureDevOpsNames.readCommitCommentsMethod, query.toJson()));
      if (this.commentReads.get(key) === read)
        answer.set(new GitCommitComments(found.count, found.isCapped, found.url));
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readCommitCommentsMethod, String(error)));
      if (this.commentReads.get(key) === read) {
        this.comments.delete(key);
        this.commentQueries.delete(key);
      }
    }
  }

  private branchAnswerOf(found: BranchPullRequest, headBranch: string): GitBranchPullRequest {
    const item: HostItem | null = found.pullRequest;
    if (Object.isNull(item) || Object.isNull(item.changes))
      return GitBranchPullRequest.none(0, 0, 0);
    this.remember(item.url, item.reference);
    const count = (...states: readonly CheckState[]): number => found.checks.filter(t => states.includes(t.state)).length;
    const row: GitPullRequestRow = new GitPullRequestRow(PullRequestDocument.instanceOf(item.reference), Resources.formatPullRequestReference(item.reference.number),
      item.title, item.url, item.state === ReferenceState.Draft, found.approvals ?? 0, count(CheckState.Succeeded), count(CheckState.Failed),
      count(CheckState.Queued, CheckState.Running), headBranch, item.changes.baseBranch);
    return GitBranchPullRequest.of(row, AzureDevOpsPullRequests.STATES[item.state], item.state === ReferenceState.Open && found.reviewDecision === ReviewDecision.Waiting,
      Resources.stateLabels[item.state]);
  }

  private static claim(reads: Map<string, number>, key: string): number {
    const read: number = (reads.get(key) ?? 0) + 1;
    reads.set(key, read);
    return read;
  }

  private static answerOf(answers: Map<string, WritableSignal<GitBranchPullRequest | null>>, key: string): WritableSignal<GitBranchPullRequest | null> {
    let answer = answers.get(key);
    if (Object.isUndefined(answer)) {
      answer = signal<GitBranchPullRequest | null>(null);
      answers.set(key, answer);
    }
    return answer;
  }

  private static branchKeyOf(remote: IRemotePlace, branch: string, headCommit: string | null): string {
    return JSON.stringify([remote.host, remote.path, branch, headCommit]);
  }

  private rowOf(row: HostPullRequestRow): GitPullRequestRow {
    this.remember(row.url, row.reference);
    return new GitPullRequestRow(PullRequestDocument.instanceOf(row.reference), Resources.formatPullRequestReference(row.reference.number), row.title,
      row.url, row.isDraft, row.approvals, row.passed, row.failing, row.pending, row.headBranch, row.baseBranch);
  }

  private headRowOf(head: HostPullRequestHead): GitPullRequestRow {
    this.remember(head.url, head.reference);
    return new GitPullRequestRow(PullRequestDocument.instanceOf(head.reference), Resources.formatPullRequestReference(head.reference.number), head.title,
      head.url, false, 0, 0, 0, 0, head.headBranch, head.baseBranch);
  }

  private static keyOf(remote: IRemotePlace): string {
    return Resources.formatRemoteKey(remote.host ?? "", remote.path ?? "");
  }
}
