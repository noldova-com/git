/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader, type JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { type IModuleLog, MethodFailureException } from "@noldova/desktop.runtime";
import { type AuthorQuery, BranchPullRequest, type BranchQuery, CheckState, type CommitQuery, type HostActivityReference, HostBranch, HostBuild, HostChanges, HostCheck,
  HostComment, HostCommit, HostCommitComments, HostingFieldException, HostItem,
  HostPerson, HostPullRequest, HostPullRequestCommitIds, HostPullRequestHead, HostPullRequestHeads, HostPullRequestList, HostPullRequestRow,
  HostPullRequestThreads, HostReference, HostRepository, HostRepositoryList, HostRepositoryOrigin, HostReviewer,
  HostReviewRequest, HostReviewRequestList, HostRun, type HostRunDetail, HostThread,
  type PullRequestDraft, type PullRequestHeadsQuery, ReferenceKind, ReferenceState, type RepositoryListQuery, type RepositoryQuery, type RepositorySearch, ReviewDecision, ThreadStatus } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { AccountSearch } from "../models/account-search.ts";
import { CheckRunState } from "../models/check-run-state.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { NewestItems } from "../models/newest-items.ts";
import type { RemoteUser } from "../models/remote-user.ts";
import { ReviewSearchAnswer } from "../models/review-search-answer.ts";
import { ReviewSearch } from "../models/review-search.ts";
import { ReviewVerdict } from "../models/review-verdict.ts";
import { RunAnswer } from "../models/run-answer.ts";
import type { SignedInAccount } from "../models/signed-in-account.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";
import type { GitHubAvatars } from "./github-avatars.ts";
import { PartReader } from "./part-reader.ts";
import { ReadTurns } from "./read-turns.ts";

export class GitHubReads {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;
  private readonly avatars: GitHubAvatars;
  private readonly parts: PartReader;
  private readonly reviewSearches: Map<string, ReviewSearch> = new Map();
  private readonly listTurns: Map<string, ReadTurns> = new Map();

  public constructor(api: GitHubApi, tokens: IGitHubTokens, avatars: GitHubAvatars, log: IModuleLog) {
    this.api = api;
    this.tokens = tokens;
    this.avatars = avatars;
    this.parts = new PartReader(log);
  }

  public readReferenceAsync(reference: HostReference, signal: AbortSignal): Promise<HostItem | null> {
    return this.readItemAsync(reference, signal, false);
  }

  public readShownReferenceAsync(reference: HostReference, signal: AbortSignal): Promise<HostItem | null> {
    return this.readItemAsync(reference, signal, true);
  }

  public async canReadRepositoryAsync(repository: GitHubRepository, signal: AbortSignal): Promise<boolean> {
    const token: string | null = await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(token))
      return false;
    const read: JsonReader | null = await this.askAsync(token, () => this.api.getAsync(repository.host, repository.path, token, signal));
    return !Object.isNull(read) && this.tokens.holds(token);
  }

  public readRunAsync(reference: HostActivityReference, signal: AbortSignal): Promise<HostRun | null> {
    return this.askRunAsync(reference, signal, false, t => t);
  }

  public readRunDetailAsync(reference: HostActivityReference, signal: AbortSignal): Promise<HostRunDetail | null> {
    return this.askRunAsync(reference, signal, true, (run, read, jobs, repository, isChangeable) =>
      RunAnswer.detailOf(run, read, jobs, repository, isChangeable));
  }

  public async readCommitAsync(reference: HostActivityReference, signal: AbortSignal): Promise<HostCommit | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const commit: HostCommit | null = await this.askAsync(token, async () => {
      const read: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatCommitPath(encodeURIComponent(reference.id))), token, signal);
      if (Object.isNull(read))
        return null;
      const avatar: string | null = await this.avatars.readAsync(GitHubApi.read(() => GitHubReads.avatarIn(read, Resources.authorField)), signal);
      signal.throwIfAborted();
      return GitHubApi.read(() => GitHubReads.commitOf(reference, read, avatar));
    });
    return this.tokens.holds(token) ? commit : null;
  }

  public async readBranchAsync(reference: HostActivityReference, signal: AbortSignal): Promise<HostBranch | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const name: string = reference.id.split(Resources.repositoryPathSeparator).map(t => encodeURIComponent(t)).join(Resources.repositoryPathSeparator);
    const branch: HostBranch | null = await this.askAsync(token, async () => {
      const read: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatBranchPath(name)), token, signal);
      if (Object.isNull(read) || GitHubApi.read(() => read.readString(Resources.nameField)) !== reference.id)
        return null;
      const commit: JsonReader = GitHubApi.read(() => read.readObject(Resources.commitField));
      const head: string = encodeURIComponent(Resources.formatHeadFilter(repository.owner, reference.id));
      const [pulls, avatar] = await Promise.all([
        this.api.getAsync(repository.host, repository.pathOf(Resources.formatOpenBranchPullsPath(head)), token, signal),
        this.avatars.readAsync(GitHubApi.read(() => GitHubReads.avatarIn(commit, Resources.authorField)), signal)]);
      signal.throwIfAborted();
      return GitHubApi.read(() => {
        const pull: HostPullRequestHead | undefined = pulls?.readObjectArray(Resources.itemsField).map(t => GitHubReads.headOf(repository, t))
          .find(t => t.headBranch === reference.id);
        const written: JsonReader = commit.readObject(Resources.commitField);
        return new HostBranch(reference, Resources.formatBranchPage(repository.host, repository.repositoryPath, name), commit.readString(Resources.shaField),
          GitHubReads.titleOf(written), GitHubReads.writerOf(commit, avatar), GitHubReads.writtenAt(written),
          pull ?? null);
      });
    });
    return this.tokens.holds(token) ? branch : null;
  }

  public async readBranchPullRequestAsync(query: BranchQuery, signal: AbortSignal, user: RemoteUser | null = null): Promise<BranchPullRequest> {
    const none: BranchPullRequest = new BranchPullRequest(null, []);
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal, user);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (!this.tokens.serves(query.host) || Object.isNull(token) || Object.isNull(repository))
      return none;
    const answer: BranchPullRequest = await this.askAsync(token, async () => {
      let pulls: readonly JsonReader[] = await this.readBranchPullsAsync(repository, query, 1, token, signal);
      if (pulls.length > 0 && Object.isUndefined(GitHubReads.ownOf(pulls, query.branch)))
        pulls = await this.readBranchPullsAsync(repository, query, Resources.branchPullsPageSize, token, signal);
      const own: JsonReader | undefined = GitHubReads.ownOf(pulls, query.branch);
      if (Object.isUndefined(own))
        return none;
      return await this.readPullAnswerAsync(repository, GitHubApi.read(() => own.readInteger(Resources.numberField)), query.headCommit, token, signal,
        query.isFresh);
    });
    return this.tokens.holds(token) ? answer : none;
  }

  public async readCommitPullRequestAsync(query: CommitQuery, signal: AbortSignal): Promise<BranchPullRequest> {
    const none: BranchPullRequest = new BranchPullRequest(null, []);
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (!this.tokens.serves(query.host) || Object.isNull(token) || Object.isNull(repository))
      return none;
    const answer: BranchPullRequest = await this.askAsync(token, async () => {
      const list: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatCommitPullRequestsPath(query.commit)), token, signal);
      const pulls: readonly JsonReader[] = Object.isNull(list) ? [] : GitHubApi.read(() => list.readObjectArray(Resources.itemsField));
      const chosen: number | null = GitHubApi.read(() => GitHubReads.bringerOf(pulls));
      return Object.isNull(chosen) ? none : await this.readPullAnswerAsync(repository, chosen, null, token, signal);
    });
    return this.tokens.holds(token) ? answer : none;
  }

  public async readPullRequestsAsync(query: RepositoryQuery, signal: AbortSignal): Promise<HostPullRequestList> {
    const none: HostPullRequestList = new HostPullRequestList([], false);
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (Object.isNull(token))
      return HostPullRequestList.signedOut();
    if (!this.tokens.serves(query.host) || Object.isNull(repository))
      return none;
    const turns: ReadTurns = this.listTurnsOf(token);
    const list: HostPullRequestList = await this.askAsync(token, async () => {
      const pulls: JsonReader | null = await turns.takeAsync(!query.isQuiet, signal,
        () => this.api.getAsync(repository.host, repository.pathOf(Resources.openPullsPath), token, signal));
      const read: readonly JsonReader[] = Object.isNull(pulls) ? [] : GitHubApi.read(() => pulls.readObjectArray(Resources.itemsField));
      return new HostPullRequestList(await this.readRowsAsync(repository, read.slice(0, HostPullRequestList.maximumRows), turns, !query.isQuiet, token, signal),
        read.length > HostPullRequestList.maximumRows);
    });
    return this.tokens.holds(token) ? list : HostPullRequestList.signedOut();
  }

  public async readPullRequestHeadsAsync(query: PullRequestHeadsQuery, signal: AbortSignal): Promise<HostPullRequestHeads> {
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (Object.isNull(token))
      return HostPullRequestHeads.signedOut();
    if (!this.tokens.serves(query.host) || Object.isNull(repository))
      return new HostPullRequestHeads([], false);
    const heads: HostPullRequestHeads = await this.askAsync(token, async () => {
      const pulls: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatOpenPullHeadsPath(query.page)),
        token, signal);
      if (Object.isNull(pulls))
        return HostPullRequestHeads.unseen();
      return GitHubApi.read(() => {
        const items: readonly JsonReader[] = pulls.readObjectArray(Resources.itemsField);
        return new HostPullRequestHeads(items.map(t => GitHubReads.headOf(repository, t)), items.length === HostPullRequestHeads.maximumRows, true, undefined,
          true, GitHubReads.defaultBranchOf(items));
      });
    });
    return this.tokens.holds(token) ? heads : HostPullRequestHeads.signedOut();
  }

  public async readRepositoriesAsync(query: RepositoryListQuery, signal: AbortSignal): Promise<HostRepositoryList> {
    return await this.listRepositoriesAsync(query.account, Resources.repositoryPages, query.isFresh, () => true, signal);
  }

  public async searchRepositoriesAsync(search: RepositorySearch, signal: AbortSignal): Promise<HostRepositoryList> {
    return await this.listRepositoriesAsync(search.account, Resources.repositorySearchPages, false, t => search.matches(t.name), signal);
  }

  public async readReviewRequestsAsync(query: RepositoryQuery, signal: AbortSignal): Promise<HostReviewRequestList> {
    const accounts: readonly SignedInAccount[] = this.tokens.serves(query.host) ? this.tokens.signedInOn(query.host) : this.tokens.signedIn;
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (accounts.length === 0)
      return HostReviewRequestList.signedOut();
    if (!this.tokens.serves(query.host) || Object.isNull(repository))
      return new HostReviewRequestList([], false);
    const settled: readonly PromiseSettledResult<AccountSearch>[] = await Promise.allSettled(accounts.map(async t =>
      new AccountSearch(t, await this.searchReviewRequestsAsync(repository, t.token))));
    signal.throwIfAborted();
    const searches: readonly AccountSearch[] = settled.flatMap(t => t.status === "fulfilled" ? [t.value] : []);
    const failures: readonly unknown[] = settled.flatMap((t): unknown[] => t.status === "rejected" ? [t.reason] : []);
    const unexpected: readonly unknown[] = failures.filter(t => !(t instanceof MethodFailureException));
    if (unexpected.length > 0 || searches.length === 0)
      throw unexpected[0] ?? failures[0];
    const held: readonly AccountSearch[] = searches.filter(t => this.tokens.holds(t.account.token));
    if (held.length === 0)
      return HostReviewRequestList.signedOut();
    const key: string = GitHubReads.repositoryKeyOf(repository.owner, repository.name);
    const rows: readonly HostReviewRequest[] = held.flatMap(({ account, answer }) => answer.rows
      .filter(t => GitHubReads.repositoryKeyOf(t.reference.owner, t.reference.repository) === key)
      .map(t => accounts.length === 1 ? t : new HostReviewRequest(t.reference, t.title, t.url, t.isDraft, t.createdAt, account.login)))
      .toSorted((a, b) => b.createdAt - a.createdAt);
    return new HostReviewRequestList(rows.slice(0, HostReviewRequestList.maximumRows),
      rows.length > HostReviewRequestList.maximumRows || held.some(t => t.answer.isCut) || failures.length > 0);
  }

  public async readCommitCommentsAsync(query: CommitQuery, signal: AbortSignal): Promise<HostCommitComments> {
    const none: HostCommitComments = HostCommitComments.none();
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (!this.tokens.serves(query.host) || Object.isNull(token) || Object.isNull(repository))
      return none;
    const answer: HostCommitComments = await this.askAsync(token, async () => {
      const [own, pulls] = await Promise.all([this.api.getAsync(repository.host, repository.pathOf(Resources.formatCommitCommentsPath(query.commit)), token, signal),
        this.api.getAsync(repository.host, repository.pathOf(Resources.formatCommitPullRequestsPath(query.commit)), token, signal)]);
      const commitComments: readonly JsonReader[] = Object.isNull(own) ? [] : GitHubApi.read(() => own.readObjectArray(Resources.itemsField));
      const number: number | null = Object.isNull(pulls) ? null : GitHubApi.read(() => GitHubReads.bringerOf(pulls.readObjectArray(Resources.itemsField)));
      const reviews: JsonReader | null = Object.isNull(number) ? null : await this.api.getAsync(repository.host, repository.pathOf(Resources.formatPullCommentsPath(number)), token, signal);
      const reviewComments: readonly JsonReader[] = Object.isNull(reviews) ? [] : GitHubApi.read(() => reviews.readObjectArray(Resources.itemsField));
      return GitHubApi.read(() => GitHubReads.commitCommentsOf(repository.host, query.commit, commitComments, reviewComments));
    });
    return this.tokens.holds(token) ? answer : none;
  }

  public async readAuthorAvatarAsync(query: AuthorQuery, signal: AbortSignal): Promise<string | null> {
    if (!this.tokens.serves(query.host))
      return null;
    const isGitHub: boolean = query.host === Resources.host;
    const email: string = query.email.trim().toLowerCase();
    if (isGitHub && Resources.noReplyPattern.test(email))
      return this.avatars.readAsync(email.replace(Resources.noReplyPattern, (_email, id: string | undefined, login: string) => Resources.formatAccountAvatar(id ?? null, login)),
        signal);
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (Object.isNull(token) || Object.isNull(repository))
      return null;
    const address: string | null = await this.askAsync(token, async () => {
      const commit: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatCommitPath(query.commit)), token, signal);
      return Object.isNull(commit) ? null : GitHubApi.read(() => commit.readNullableObject(Resources.authorField)?.readNullableString(Resources.avatarUrlField) ?? null);
    });
    const avatar: string | null = isGitHub ? await this.avatars.readAsync(address, signal)
      : await this.avatars.readAsync(address, signal, repository.host, token);
    return this.tokens.holds(token) ? avatar : null;
  }

  public async readPullRequestAsync(reference: HostReference, signal: AbortSignal): Promise<HostPullRequest | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const pullRequest: HostPullRequest | null = await this.askAsync(token, async () => {
      const pull: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatPullPath(reference.number)), token, signal);
      if (Object.isNull(pull))
        return null;
      const commit: string = GitHubApi.read(() => pull.readObject(Resources.headField).readString(Resources.shaField));
      const [avatar, reviews, runs] = await Promise.all([this.avatars.readAsync(GitHubApi.read(() => GitHubReads.avatarUrlOf(pull)), signal),
        this.readReviewsAsync(repository, reference.number, token, signal), this.readCheckRunsAsync(repository, commit, token, signal, false)]);
      signal.throwIfAborted();
      return GitHubApi.read(() => this.pullRequestPageOf(reference, pull, avatar, reviews, runs));
    });
    return this.tokens.holds(token) ? pullRequest : null;
  }

  public async readPullRequestThreadsAsync(reference: HostReference, signal: AbortSignal): Promise<HostPullRequestThreads> {
    const none: HostPullRequestThreads = new HostPullRequestThreads([], false);
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return none;
    const threads: HostPullRequestThreads = await this.askAsync(token, async () => {
      const pull: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatPullPath(reference.number)), token, signal);
      if (Object.isNull(pull))
        return none;
      const conversationCount: number = GitHubApi.read(() => pull.readInteger(Resources.commentsField));
      const reviewCount: number = GitHubApi.read(() => pull.readInteger(Resources.reviewCommentsField));
      const [conversation, reviews] = await Promise.all([
        this.readNewestAsync(repository.host, page => repository.pathOf(Resources.formatIssueCommentsPath(reference.number, page)), conversationCount, token, signal),
        this.readNewestAsync(repository.host, page => repository.pathOf(Resources.formatPullCommentsPagePath(reference.number, page)), reviewCount, token, signal)]);
      return GitHubApi.read(() => new HostPullRequestThreads(GitHubReads.threadsOf(conversation.items, reviews.items), conversation.hasMore || reviews.hasMore));
    });
    return this.tokens.holds(token) ? threads : none;
  }

  public async readPullRequestCommitIdsAsync(reference: HostReference, signal: AbortSignal): Promise<HostPullRequestCommitIds> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return HostPullRequestCommitIds.unknown();
    const commits: HostPullRequestCommitIds = await this.askAsync(token, async () => {
      const path: string = repository.pathOf(Resources.formatPullCommitsPath(reference.number, HostPullRequestCommitIds.maximumCount));
      const page: JsonReader | null = await this.api.getAsync(repository.host, path, token, signal);
      if (Object.isNull(page))
        return HostPullRequestCommitIds.unknown();
      return GitHubApi.read(() => GitHubReads.commitIdsOf(page.readObjectArray(Resources.itemsField)));
    });
    return this.tokens.holds(token) ? commits : HostPullRequestCommitIds.unknown();
  }

  public async readRepositoryOriginAsync(query: RepositoryQuery, signal: AbortSignal): Promise<HostRepositoryOrigin> {
    const token: string | null = await this.tokens.tokenForAsync(query.host, query.path, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(query.host, query.path);
    if (!this.tokens.serves(query.host) || Object.isNull(token) || Object.isNull(repository))
      return HostRepositoryOrigin.unknown();
    const origin: HostRepositoryOrigin = await this.askAsync(token, async () => {
      const item: JsonReader | null = await this.api.getAsync(repository.host, repository.path, token, signal);
      return Object.isNull(item) ? HostRepositoryOrigin.unknown() : GitHubApi.read(() => GitHubReads.originOf(item));
    });
    return this.tokens.holds(token) ? origin : HostRepositoryOrigin.unknown();
  }

  public async createPullRequestAsync(draft: PullRequestDraft, signal: AbortSignal, chosen: string | null = null): Promise<HostItem> {
    const token: string | null = chosen ?? await this.tokens.tokenForAsync(draft.host, draft.path, signal);
    if (Object.isNull(token) || !this.tokens.holds(token))
      throw GitHubApi.failure(FailureCode.Unauthorized, Resources.signedOutMessage);
    const repository: GitHubRepository | null = GitHubRepository.parse(draft.host, draft.path);
    if (!this.tokens.serves(draft.host) || Object.isNull(repository))
      throw GitHubApi.failure(FailureCode.InvalidParams, Resources.otherHostMessage);
    return this.askAsync(token, async () => {
      const created: JsonReader = await this.api.postAsync(repository.host, repository.pathOf(Resources.pullsPath), token, {
        [Resources.titleField]: draft.title, [Resources.bodyField]: draft.body, [Resources.headField]: draft.headBranch, [Resources.baseField]: draft.baseBranch,
        [Resources.draftField]: draft.isDraft
      }, signal);
      return GitHubApi.read(() => GitHubReads.pullRequestOf(repository.referenceOf(created.readInteger(Resources.numberField)), created, null));
    });
  }

  private async askRunAsync<T>(reference: HostActivityReference, signal: AbortSignal, isDetail: boolean,
    build: (run: HostRun, read: JsonReader, jobs: readonly JsonReader[], repository: GitHubRepository, isChangeable: boolean) => T): Promise<T | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const run: T | null = await this.askAsync(token, async () => {
      const id: string = encodeURIComponent(reference.id);
      const [read, jobs, isChangeable] = await Promise.all([
        this.api.getAsync(repository.host, repository.pathOf(Resources.formatRunPath(id)), token, signal, isDetail),
        this.readRunJobsAsync(repository, id, token, signal, isDetail), isDetail ? this.isChangeableAsync(repository, token, signal) : Promise.resolve(false)]);
      if (Object.isNull(read) || Object.isNull(jobs))
        return null;
      const avatar: string | null = await this.avatars.readAsync(GitHubApi.read(() => GitHubReads.avatarIn(read, Resources.actorField)), signal);
      signal.throwIfAborted();
      return GitHubApi.read(() => build(GitHubReads.runOf(reference, read, jobs, avatar), read, jobs, repository, isChangeable));
    });
    return this.tokens.holds(token) ? run : null;
  }

  private async isChangeableAsync(repository: GitHubRepository, token: string, signal: AbortSignal): Promise<boolean> {
    const read: JsonReader | null = await this.api.getAsync(repository.host, repository.path, token, signal);
    return !Object.isNull(read) && GitHubApi.read(() => RunAnswer.isChangeable(read));
  }

  private async readItemAsync(reference: HostReference, signal: AbortSignal, withAvatar: boolean): Promise<HostItem | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const item: HostItem | null = await this.askAsync(token, async () => {
      const issue: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatIssuePath(reference.number)), token, signal);
      if (Object.isNull(issue))
        return null;
      const reading: Promise<string | null> = withAvatar ? this.avatars.readAsync(GitHubApi.read(() => GitHubReads.avatarUrlOf(issue)), signal) : Promise.resolve(null);
      const asking: Promise<JsonReader | null> = issue.hasField(Resources.pullRequestField)
        ? this.api.getAsync(repository.host, repository.pathOf(Resources.formatPullPath(reference.number)), token, signal) : Promise.resolve(issue);
      const [pull, avatar] = await Promise.all([asking, reading]);
      signal.throwIfAborted();
      if (pull === issue)
        return GitHubApi.read(() => GitHubReads.issueOf(reference, issue, avatar));
      return Object.isNull(pull) ? null : GitHubApi.read(() => GitHubReads.pullRequestOf(reference, pull, avatar));
    });
    return this.tokens.holds(token) ? item : null;
  }

  private async readBranchPullsAsync(repository: GitHubRepository, query: BranchQuery, count: number, token: string,
    signal: AbortSignal): Promise<readonly JsonReader[]> {
    const head: string = encodeURIComponent(GitHubReads.headFilterOf(repository, query.branch));
    const list: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatBranchPullsPath(head, count)), token, signal,
      query.isFresh);
    return Object.isNull(list) ? [] : GitHubApi.read(() => list.readObjectArray(Resources.itemsField));
  }

  private async readPullAnswerAsync(repository: GitHubRepository, number: number, headCommit: string | null, token: string,
    signal: AbortSignal, isFresh: boolean = false): Promise<BranchPullRequest> {
    const pull: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatPullPath(number)), token, signal, isFresh);
    if (Object.isNull(pull))
      return new BranchPullRequest(null, []);
    const pullRequest: HostItem = GitHubApi.read(() => GitHubReads.pullRequestOf(repository.referenceOf(number), pull, null));
    const commit: string = headCommit ?? GitHubApi.read(() => pull.readObject(Resources.headField).readString(Resources.shaField));
    const checks: HostCheck[] = await this.readChecksAsync(repository, commit, token, signal, isFresh);
    return new BranchPullRequest(pullRequest, checks, await this.readReviewDecisionAsync(repository, number, token, signal, isFresh));
  }

  private async readChecksAsync(repository: GitHubRepository, commit: string, token: string, signal: AbortSignal, isFresh: boolean = false): Promise<HostCheck[]> {
    const runs: readonly JsonReader[] = await this.readCheckRunsAsync(repository, commit, token, signal, isFresh);
    return GitHubApi.read(() => runs.map(GitHubReads.checkOf));
  }

  private async readCheckRunsAsync(repository: GitHubRepository, commit: string, token: string, signal: AbortSignal,
    isFresh: boolean): Promise<readonly JsonReader[]> {
    const runs: JsonReader[] = [];
    for (let page: number = 1; ; page++) {
      const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatCheckRunsPath(commit, page)), token, signal,
        isFresh);
      if (Object.isNull(answer))
        return runs;
      const total: number = GitHubApi.read(() => answer.readInteger(Resources.totalCountField));
      const read: readonly JsonReader[] = GitHubApi.read(() => GitHubReads.partsOf(answer, Resources.checkRunsField));
      runs.push(...read);
      if (read.length === 0 || runs.length >= total)
        return runs;
    }
  }

  private async readRunJobsAsync(repository: GitHubRepository, id: string, token: string, signal: AbortSignal, isFresh: boolean): Promise<readonly JsonReader[] | null> {
    const jobs: JsonReader[] = [];
    for (let page: number = 1; ; page++) {
      const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatRunJobsPath(id, page)), token, signal, isFresh);
      if (Object.isNull(answer))
        return null;
      const total: number = GitHubApi.read(() => answer.readInteger(Resources.totalCountField));
      const read: readonly JsonReader[] = GitHubApi.read(() => answer.readObjectArray(Resources.jobsField));
      jobs.push(...read);
      if (read.length === 0 || jobs.length >= total)
        return jobs;
    }
  }

  private readReviewsAsync(repository: GitHubRepository, number: number, token: string, signal: AbortSignal): Promise<readonly JsonReader[]> {
    return this.readPagesAsync(repository.host, page => repository.pathOf(Resources.formatReviewsPath(number, page)), Resources.reviewsPageSize, token, signal);
  }

  private async readNewestAsync(host: string, pathOf: (page: number) => string, count: number, token: string, signal: AbortSignal): Promise<NewestItems> {
    const kept: number = Resources.newestCommentsCount;
    const first: number = count <= kept ? 1 : Math.floor((count - kept) / Resources.commentsPageSize) + 1;
    const items: JsonReader[] = [];
    for (let page: number = first; ; page++) {
      const answer: JsonReader | null = await this.api.getAsync(host, pathOf(page), token, signal);
      const read: readonly JsonReader[] = Object.isNull(answer) ? [] : GitHubApi.read(() => answer.readObjectArray(Resources.itemsField));
      items.push(...read);
      if (read.length < Resources.commentsPageSize)
        return new NewestItems(items.slice(-kept), first > 1 || items.length > kept);
    }
  }

  private async readPagesAsync(host: string, pathOf: (page: number) => string, pageSize: number, token: string, signal: AbortSignal): Promise<readonly JsonReader[]> {
    const items: JsonReader[] = [];
    for (let page: number = 1; ; page++) {
      const answer: JsonReader | null = await this.api.getAsync(host, pathOf(page), token, signal);
      const read: readonly JsonReader[] = Object.isNull(answer) ? [] : GitHubApi.read(() => GitHubReads.partsOf(answer, Resources.itemsField));
      items.push(...read);
      if (read.length < pageSize)
        return items;
    }
  }

  private listTurnsOf(token: string): ReadTurns {
    for (const kept of this.listTurns.keys()) {
      if (!this.tokens.holds(kept))
        this.listTurns.delete(kept);
    }
    const turns: ReadTurns = this.listTurns.get(token) ?? new ReadTurns(Resources.listTurns);
    this.listTurns.set(token, turns);
    return turns;
  }

  private async readRowsAsync(repository: GitHubRepository, pulls: readonly JsonReader[], turns: ReadTurns, isUrgent: boolean, token: string,
    signal: AbortSignal): Promise<readonly HostPullRequestRow[]> {
    const failed: AbortController = new AbortController();
    const reading: AbortSignal = AbortSignal.any([signal, failed.signal]);
    try {
      return await Promise.all(pulls.map(t => turns.takeAsync(isUrgent, reading, () => this.readRowAsync(repository, t, token, reading))));
    }
    catch (error) {
      failed.abort();
      throw error;
    }
  }

  private async readRowAsync(repository: GitHubRepository, pull: JsonReader, token: string, signal: AbortSignal): Promise<HostPullRequestRow> {
    const number: number = GitHubApi.read(() => pull.readInteger(Resources.numberField));
    const head: JsonReader = GitHubApi.read(() => pull.readObject(Resources.headField));
    const commit: string = GitHubApi.read(() => head.readString(Resources.shaField));
    const [checks, verdicts] = await Promise.all([this.readChecksAsync(repository, commit, token, signal), this.readVerdictsAsync(repository, number, token, signal)]);
    return GitHubApi.read(() => HostPullRequestRow.of(repository.referenceOf(number),
      pull.readString(Resources.titleField), pull.readString(Resources.htmlUrlField), pull.readBoolean(Resources.draftField),
      verdicts.filter(t => t === Resources.approvedReview).length, checks,
      GitHubReads.headBranchOf(head, pull.readObject(Resources.baseField)), pull.readObject(Resources.baseField).readString(Resources.refField)));
  }

  private async readReviewDecisionAsync(repository: GitHubRepository, number: number, token: string, signal: AbortSignal,
    isFresh: boolean): Promise<ReviewDecision> {
    const verdicts: readonly string[] = await this.readVerdictsAsync(repository, number, token, signal, isFresh);
    return verdicts.includes(Resources.changesRequestedReview) ? ReviewDecision.ChangesRequested
      : verdicts.includes(Resources.approvedReview) ? ReviewDecision.Approved : ReviewDecision.Waiting;
  }

  private async readVerdictsAsync(repository: GitHubRepository, number: number, token: string, signal: AbortSignal,
    isFresh: boolean = false): Promise<readonly string[]> {
    const latest: Map<string, string> = new Map<string, string>();
    for (let page: number = 1; ; page++) {
      const reviews: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatReviewsPath(number, page)), token, signal,
        isFresh);
      const read: readonly ReviewVerdict[] = Object.isNull(reviews) ? []
        : GitHubApi.read(() => reviews.readObjectArray(Resources.itemsField).map(GitHubReads.reviewOf));
      for (const { login, state } of read)
        if (!Object.isNull(login) && (state === Resources.approvedReview || state === Resources.changesRequestedReview || state === Resources.dismissedReview))
          latest.set(login, state);
      if (read.length < Resources.reviewsPageSize)
        break;
    }
    return [...latest.values()];
  }

  private searchReviewRequestsAsync(repository: GitHubRepository, token: string): Promise<ReviewSearchAnswer> {
    const now: number = Date.now();
    for (const kept of this.reviewSearches.keys()) {
      if (!this.tokens.holds(kept))
        this.reviewSearches.delete(kept);
    }
    const held: ReviewSearch | undefined = this.reviewSearches.get(token);
    if (!Object.isUndefined(held) && now - held.startedAt < Resources.reviewRequestsHeldFor
      && !this.api.isOutdatedSince(repository.host, repository.path, held.startedAt))
      return held.answer;
    const answer: Promise<ReviewSearchAnswer> = this.askAsync<ReviewSearchAnswer>(token, async () => {
      const found: JsonReader | null = await this.api.getAsync(repository.host, Resources.reviewRequestsPath, token, new AbortController().signal,
        !Object.isUndefined(held));
      return Object.isNull(found) ? new ReviewSearchAnswer([], false) : GitHubApi.read(() => GitHubReads.reviewSearchOf(repository.host, found));
    });
    this.reviewSearches.set(token, new ReviewSearch(token, now, answer));
    return answer;
  }

  private async askAsync<T>(token: string, ask: () => Promise<T>): Promise<T> {
    try {
      return await ask();
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async listRepositoriesAsync(id: number, pages: number, isFresh: boolean, keeps: (row: HostRepository) => boolean,
    signal: AbortSignal): Promise<HostRepositoryList> {
    const host: string | null = this.tokens.hostOf(id);
    const account: SignedInAccount | undefined = Object.isNull(host) ? undefined : this.tokens.signedInOn(host).find(t => t.id === id);
    if (Object.isNull(host) || Object.isUndefined(account))
      return HostRepositoryList.signedOut();
    const list: HostRepositoryList = await this.askAsync(account.token, async () => {
      const rows: HostRepository[] = [];
      const names: Set<string> = new Set();
      for (let page = 1; page <= pages; page++) {
        const answer: JsonReader | null = await this.api.getAsync(host, Resources.formatPagePath(Resources.repositoriesPath, page), account.token, signal, isFresh);
        const read: readonly JsonReader[] = Object.isNull(answer) ? [] : GitHubApi.read(() => answer.readObjectArray(Resources.itemsField));
        for (const row of read.map(t => GitHubReads.repositoryOf(t))) {
          if (names.has(row.name) || !keeps(row))
            continue;
          if (rows.length === HostRepositoryList.maximumRows)
            return new HostRepositoryList(rows, true);
          names.add(row.name);
          rows.push(row);
        }
        if (read.length < Resources.repositoriesPageSize)
          return new HostRepositoryList(rows, false);
      }
      return new HostRepositoryList(rows, true);
    });
    return this.tokens.holds(account.token) ? list : HostRepositoryList.signedOut();
  }

  private pullRequestPageOf(reference: HostReference, pull: JsonReader, avatar: string | null, reviews: readonly JsonReader[],
    runs: readonly JsonReader[]): HostPullRequest {
    const autoMerge: JsonReader | null = pull.readNullableObject(Resources.autoMergeField);
    const mergeableState: string = pull.readString(Resources.mergeableStateField);
    const item: HostItem = GitHubReads.pullRequestOf(reference, pull, avatar);
    return new HostPullRequest(item, this.reviewersOf(pull, reviews), [], runs.map(t => this.buildOf(t, item.createdAt)),
      !Object.isNull(autoMerge), pull.readNullableString(Resources.bodyField) ?? "", pull.readInteger(Resources.commitsField), [],
      Object.isNull(autoMerge) ? null : autoMerge.readString(Resources.mergeMethodField),
      mergeableState === Resources.unknownMergeableState ? null : mergeableState === Resources.dirtyMergeableState);
  }

  // A review that can't be read counts as unknown: it takes the place of an approval, and never of a request for changes.
  private reviewersOf(pull: JsonReader, reviews: readonly JsonReader[]): HostReviewer[] {
    const author: string | null = pull.readNullableObject(Resources.userField)?.readNonBlankString(Resources.loginField) ?? null;
    const unknown: HostPerson = new HostPerson(Resources.unknownReviewer, null, null);
    const people: Map<string, HostPerson> = new Map<string, HostPerson>();
    const verdicts: Map<string, string> = new Map<string, string>();
    for (const review of reviews) {
      const reviewer: HostPerson | null = this.reviewerOf(review, unknown);
      const state: string = this.parts.read(() => review.readOneOf(Resources.stateField, Resources.reviewStates), Resources.unreadReview);
      const person: HostPerson = reviewer ?? unknown;
      const isLeftOut: boolean = Object.isNull(reviewer) && !Resources.statesShownWithoutReviewer.includes(state);
      if (isLeftOut || state === Resources.pendingReview || person.login === author)
        continue;
      people.set(person.login, person);
      const verdict: string = person === unknown && state !== Resources.changesRequestedReview ? Resources.unreadReview : state;
      const isHidingChanges: boolean = verdict === Resources.unreadReview && verdicts.get(person.login) === Resources.changesRequestedReview;
      if (state !== Resources.commentedReview && !isHidingChanges)
        verdicts.set(person.login, verdict);
    }
    const asked: readonly HostPerson[] = pull.readObjectArray(Resources.requestedReviewersField).map(GitHubReads.personOf);
    const askedLogins: ReadonlySet<string> = new Set(asked.map(t => t.login));
    const reviewed: readonly HostReviewer[] = [...people.values()].filter(t => !askedLogins.has(t.login)).map(t => {
      const state: string | undefined = verdicts.get(t.login);
      return state === Resources.approvedReview ? new HostReviewer(t, 1, Resources.approvedLabel, false)
        : state === Resources.changesRequestedReview ? new HostReviewer(t, -1, Resources.changesRequestedLabel, false)
          : new HostReviewer(t, 0, state === Resources.unreadReview ? Resources.unreadReviewLabel : Resources.commentedLabel, false);
    });
    const teams: readonly HostPerson[] = pull.readObjectArray(Resources.requestedTeamsField).map(GitHubReads.teamOf);
    return [...reviewed, ...[...asked, ...teams].map(t => new HostReviewer(t, 0, Resources.reviewRequestedLabel, false))];
  }

  private reviewerOf(review: JsonReader, unknown: HostPerson): HostPerson | null {
    const user: JsonReader | null | undefined = this.parts.read(() => review.readNullableObject(Resources.userField), undefined);
    if (Object.isNull(user))
      return null;
    const login: string | null = Object.isUndefined(user) ? null : this.parts.read(() => user.readNonBlankString(Resources.loginField), null);
    return Object.isUndefined(user) || Object.isNull(login) ? unknown : new HostPerson(login, null, this.parts.read(() => GitHubReads.profileOf(user), null));
  }

  // A check run never reads better than it is: without a readable status it waits, and one that ended without a readable conclusion failed.
  // GitHub ends some skipped check runs a second before their start, so an end is never before the start.
  private buildOf(run: JsonReader, openedAt: number): HostBuild {
    const name: string = this.parts.read(() => run.readNonBlankString(Resources.nameField), Resources.unnamedCheck);
    const isCompleted: boolean = this.parts.read(() => run.readOneOf(Resources.statusField, Resources.checkStatuses) === Resources.completedCheckStatus, false);
    const state: CheckState = this.parts.read(() => {
      if (isCompleted)
        run.readOneOf(Resources.conclusionField, Resources.checkConclusions);
      return CheckRunState.of(run);
    }, isCompleted ? CheckState.Failed : CheckState.Queued);
    const url: string | null = this.parts.read(() => new HostCheck(name, state, run.readNullableString(Resources.htmlUrlField)).url, null);
    const startedAt: number | null = this.timeOf(run, Resources.startedAtField);
    const completedAt: number = this.timeOf(run, Resources.completedAtField) ?? startedAt ?? openedAt;
    return new HostBuild(name, state, url, startedAt, isCompleted ? Math.max(completedAt, startedAt ?? completedAt) : null);
  }

  private timeOf(run: JsonReader, field: string): number | null {
    return this.parts.read(() => {
      const text: string | null = run.readNullableString(field);
      const time: number | null = Object.isNull(text) ? null : Date.parse(text);
      if (!Object.isNull(time) && !(time > 0))
        throw new HostingFieldException(JsonReader.formatKeyPath(run.path, field), Resources.timeExpected);
      return time;
    }, null);
  }

  // Each item of a list; one that isn't an object is an item without fields, so it fails where it is read, not the list.
  private static partsOf(answer: JsonReader, field: string): readonly JsonReader[] {
    const items: JsonValue = answer.readValue(field);
    return !Array.isArray(items) ? answer.readObjectArray(field) : items.map((t: JsonValue, index: number) =>
      JsonReader.fromValue(typeof t === "object" && !Object.isNull(t) && !Array.isArray(t) ? t : {}, Resources.formatItemPath(JsonReader.formatKeyPath(answer.path, field), index)));
  }

  private static commitIdsOf(commits: readonly JsonReader[]): HostPullRequestCommitIds {
    return commits.length < HostPullRequestCommitIds.maximumCount ? new HostPullRequestCommitIds(commits.map(t => t.readString(Resources.shaField)))
      : HostPullRequestCommitIds.unknown();
  }

  private static defaultBranchOf(pulls: readonly JsonReader[]): string | null {
    const repository: JsonReader | undefined = pulls[0]?.readObject(Resources.baseField).readObject(Resources.repoField);
    return repository?.hasField(Resources.defaultBranchField) === true ? repository.readString(Resources.defaultBranchField) : null;
  }

  private static headOf(repository: GitHubRepository, pull: JsonReader): HostPullRequestHead {
    const head: JsonReader = pull.readObject(Resources.headField);
    const base: JsonReader = pull.readObject(Resources.baseField);
    return new HostPullRequestHead(repository.referenceOf(pull.readInteger(Resources.numberField)), pull.readString(Resources.titleField),
      pull.readString(Resources.htmlUrlField), GitHubReads.headBranchOf(head, base), base.readString(Resources.refField), undefined,
      head.readString(Resources.shaField));
  }

  private static ownOf(pulls: readonly JsonReader[], branch: string): JsonReader | undefined {
    return GitHubApi.read(() => pulls.find(t => GitHubReads.headBranchOf(t.readObject(Resources.headField), t.readObject(Resources.baseField)) === branch));
  }

  private static headBranchOf(head: JsonReader, base: JsonReader): string {
    const branch: string = head.readString(Resources.refField);
    const source: JsonReader | null = head.readNullableObject(Resources.repoField);
    if (Object.isNull(source))
      return Resources.formatForkBranch(Resources.ghostLogin, branch);
    const name: string = source.readString(Resources.fullNameField);
    return name === base.readObject(Resources.repoField).readString(Resources.fullNameField) ? branch : Resources.formatForkBranch(name, branch);
  }

  private static headFilterOf(repository: GitHubRepository, branch: string): string {
    const [, owner = repository.owner, name = branch]: readonly string[] = Resources.forkBranchPattern.exec(branch) ?? [];
    return Resources.formatHeadFilter(owner, name);
  }

  private static originOf(item: JsonReader): HostRepositoryOrigin {
    const path: string = item.readString(Resources.fullNameField);
    if (!item.readBoolean(Resources.forkField))
      return new HostRepositoryOrigin(path, null);
    const parent: JsonReader | null = item.hasField(Resources.parentField) ? item.readNullableObject(Resources.parentField) : null;
    return Object.isNull(parent) ? HostRepositoryOrigin.unknown() : new HostRepositoryOrigin(path, parent.readString(Resources.fullNameField));
  }

  private static repositoryOf(item: JsonReader): HostRepository {
    return GitHubApi.read(() => {
      const pushedAt: string | null = item.readNullableString(Resources.pushedAtField);
      return new HostRepository(item.readString(Resources.fullNameField), item.readString(Resources.cloneUrlField), item.readBoolean(Resources.privateField),
        Object.isNull(pushedAt) ? null : Date.parse(pushedAt), item.readObject(Resources.ownerField).readString(Resources.loginField), item.readBoolean(Resources.forkField));
    });
  }

  private static reviewSearchOf(host: string, found: JsonReader): ReviewSearchAnswer {
    const items: readonly JsonReader[] = found.readObjectArray(Resources.itemsField);
    const rows: HostReviewRequest[] = [];
    for (const item of items) {
      const address: string = item.readString(Resources.repositoryUrlField);
      const prefix: string = Resources.formatRepositoryApiPrefix(host);
      const repository: GitHubRepository | null = address.startsWith(prefix) ? GitHubRepository.parse(host, address.slice(prefix.length)) : null;
      if (!Object.isNull(repository))
        rows.push(new HostReviewRequest(repository.referenceOf(item.readInteger(Resources.numberField)),
          item.readString(Resources.titleField), item.readString(Resources.htmlUrlField), item.hasField(Resources.draftField) && item.readBoolean(Resources.draftField),
          Date.parse(item.readString(Resources.createdAtField))));
    }
    return new ReviewSearchAnswer(rows, found.readInteger(Resources.totalCountField) > items.length || found.readBoolean(Resources.incompleteResultsField));
  }

  private static bringerOf(pulls: readonly JsonReader[]): number | null {
    const merged: JsonReader | undefined = pulls.find(t => !Object.isNull(t.readNullableString(Resources.mergedAtField)) && GitHubReads.isIntoDefault(t));
    const chosen: JsonReader | undefined = merged ?? pulls[0];
    return Object.isUndefined(chosen) ? null : chosen.readInteger(Resources.numberField);
  }

  private static isIntoDefault(pull: JsonReader): boolean {
    const base: JsonReader = pull.readObject(Resources.baseField);
    return base.readString(Resources.refField) === base.readObject(Resources.repoField).readString(Resources.defaultBranchField);
  }

  private static commitCommentsOf(host: string, commit: string, commitComments: readonly JsonReader[], reviewComments: readonly JsonReader[]): HostCommitComments {
    const onCommit: readonly JsonReader[] = reviewComments.filter(t => [Resources.commitIdField, Resources.originalCommitIdField]
      .some(field => t.hasField(field) && t.readNullableString(field) === commit));
    const first: JsonReader | undefined = commitComments[0] ?? onCommit[0];
    const url: URL | null = Object.isUndefined(first) ? null : URL.parse(first.readString(Resources.htmlUrlField));
    if (Object.isNull(url) || url.protocol !== Resources.httpsProtocol || url.host !== host || url.username.length > 0 || url.password.length > 0)
      return HostCommitComments.none();
    const count: number = commitComments.length + onCommit.length;
    return new HostCommitComments(Math.min(count, HostCommitComments.maximumCount), count > HostCommitComments.maximumCount
      || commitComments.length >= Resources.commentsPageSize || reviewComments.length >= Resources.commentsPageSize, url.href);
  }

  private static repositoryKeyOf(owner: string, name: string): string {
    return `${owner}/${name}`.toLowerCase();
  }

  private static avatarUrlOf(item: JsonReader): string | null {
    return item.readNullableObject(Resources.userField)?.readNullableString(Resources.avatarUrlField) ?? null;
  }

  private static profileOf(user: JsonReader): string | null {
    const address: string | null = user.hasField(Resources.htmlUrlField) ? user.readNullableString(Resources.htmlUrlField) : null;
    const url: URL | null = Object.isNull(address) ? null : URL.parse(address);
    return Object.isNull(url) || url.protocol !== Resources.httpsProtocol || url.username.length > 0 || url.password.length > 0 ? null : address;
  }

  private static issueOf(reference: HostReference, issue: JsonReader, avatar: string | null): HostItem {
    const isOpen: boolean = issue.readString(Resources.stateField) === Resources.openState;
    const notPlanned: boolean = issue.readNullableString(Resources.stateReasonField) === Resources.notPlannedReason;
    const state: ReferenceState = isOpen ? ReferenceState.Open : notPlanned ? ReferenceState.ClosedNotPlanned : ReferenceState.ClosedDone;
    const closedAt: number | null = isOpen ? null : Date.parse(issue.readString(Resources.closedAtField));
    return GitHubReads.itemOf(reference, ReferenceKind.Issue, state, issue, closedAt, avatar, null);
  }

  private static pullRequestOf(reference: HostReference, pull: JsonReader, avatar: string | null): HostItem {
    const head: JsonReader = pull.readObject(Resources.headField);
    const changes: HostChanges = new HostChanges(pull.readInteger(Resources.additionsField), pull.readInteger(Resources.deletionsField),
      pull.readInteger(Resources.changedFilesField), head.readString(Resources.refField), pull.readObject(Resources.baseField).readString(Resources.refField),
      head.readString(Resources.shaField));
    const mergedAt: string | null = pull.readNullableString(Resources.mergedAtField);
    const isOpen: boolean = pull.readString(Resources.stateField) === Resources.openState;
    const state: ReferenceState = !Object.isNull(mergedAt) ? ReferenceState.Merged : !isOpen ? ReferenceState.Closed
      : pull.readBoolean(Resources.draftField) ? ReferenceState.Draft : ReferenceState.Open;
    const closedAt: number | null = !Object.isNull(mergedAt) ? Date.parse(mergedAt) : isOpen ? null : Date.parse(pull.readString(Resources.closedAtField));
    return GitHubReads.itemOf(reference, ReferenceKind.PullRequest, state, pull, closedAt, avatar, changes);
  }

  private static itemOf(reference: HostReference, kind: ReferenceKind, state: ReferenceState, item: JsonReader, closedAt: number | null,
    avatar: string | null, changes: HostChanges | null): HostItem {
    const user: JsonReader | null = item.readNullableObject(Resources.userField);
    const author: HostPerson | null = Object.isNull(user) ? null : new HostPerson(user.readNonBlankString(Resources.loginField), avatar, GitHubReads.profileOf(user));
    return new HostItem(reference, kind, state, item.readString(Resources.titleField), item.readString(Resources.htmlUrlField), author,
      Date.parse(item.readString(Resources.createdAtField)), closedAt, item.readInteger(Resources.commentsField), changes);
  }

  private static threadsOf(conversation: readonly JsonReader[], reviews: readonly JsonReader[]): HostThread[] {
    const onFiles: Map<number, HostThread> = new Map<number, HostThread>();
    for (const comment of reviews.filter(GitHubReads.hasText)) {
      const replyTo: number | null = comment.hasField(Resources.inReplyToIdField) ? comment.readNullableInteger(Resources.inReplyToIdField) : null;
      const root: number = replyTo ?? comment.readInteger(Resources.idField);
      const held: HostThread | undefined = onFiles.get(root);
      onFiles.set(root, Object.isUndefined(held)
        ? new HostThread(GitHubReads.fileThreadIdOf(root), ThreadStatus.None, comment.readNonBlankString(Resources.pathField),
          comment.readNullableInteger(Resources.lineField) ?? comment.readNullableInteger(Resources.originalLineField), [GitHubReads.commentOf(comment, null)])
        : new HostThread(held.id, held.state, held.path, held.line,
          [...held.comments, GitHubReads.commentOf(comment, held.comments.some(t => t.id === replyTo) ? replyTo : null)]));
    }
    const threads: readonly HostThread[] = [...conversation.filter(GitHubReads.hasText).map(t => new HostThread(
      GitHubReads.conversationThreadIdOf(t.readInteger(Resources.idField)), ThreadStatus.None, null, null, [GitHubReads.commentOf(t, null)])), ...onFiles.values()];
    return threads.toSorted((a, b) => GitHubReads.startOf(a) - GitHubReads.startOf(b));
  }

  private static conversationThreadIdOf(commentId: number): number {
    return commentId * 2;
  }

  private static fileThreadIdOf(rootId: number): number {
    return rootId * 2 + 1;
  }

  private static hasText(comment: JsonReader): boolean {
    return (comment.readNullableString(Resources.bodyField) ?? "").trim().length > 0;
  }

  private static startOf(thread: HostThread): number {
    return Math.min(...thread.comments.map(t => t.publishedAt));
  }

  private static commentOf(comment: JsonReader, parent: number | null): HostComment {
    const user: JsonReader | null = comment.readNullableObject(Resources.userField);
    return new HostComment(comment.readInteger(Resources.idField), parent, Object.isNull(user) ? new HostPerson(Resources.ghostLogin, null, null) : GitHubReads.personOf(user),
      Date.parse(comment.readString(Resources.createdAtField)), comment.readString(Resources.bodyField));
  }

  private static teamOf(team: JsonReader): HostPerson {
    return new HostPerson(team.readNonBlankString(Resources.nameField), null, GitHubReads.profileOf(team));
  }

  private static runOf(reference: HostActivityReference, run: JsonReader, jobs: readonly JsonReader[], avatar: string | null): HostRun {
    const state: CheckState = CheckRunState.of(run);
    const actor: JsonReader | null = run.readNullableObject(Resources.actorField);
    const startedAt: number = Date.parse(run.readString(Resources.runStartedAtField));
    const isFinished: boolean = state !== CheckState.Queued && state !== CheckState.Running;
    const states: readonly CheckState[] = jobs.map(t => CheckRunState.of(t));
    return new HostRun(reference, run.readNonBlankString(Resources.nameField), state, run.readString(Resources.htmlUrlField),
      Object.isNull(actor) ? null : new HostPerson(actor.readNonBlankString(Resources.loginField), avatar, GitHubReads.profileOf(actor)),
      run.readNullableString(Resources.headBranchField), run.readString(Resources.headShaField), startedAt,
      isFinished ? Math.max(startedAt, Date.parse(run.readString(Resources.updatedAtField))) : null,
      states.filter(t => t === CheckState.Failed).length, states.filter(t => t === CheckState.Succeeded).length);
  }

  private static commitOf(reference: HostActivityReference, read: JsonReader, avatar: string | null): HostCommit {
    const commit: JsonReader = read.readObject(Resources.commitField);
    const stats: JsonReader = read.readObject(Resources.statsField);
    const files: number = read.readObjectArray(Resources.filesField).length;
    return new HostCommit(reference, read.readString(Resources.shaField), GitHubReads.titleOf(commit), read.readString(Resources.htmlUrlField),
      GitHubReads.writerOf(read, avatar), GitHubReads.writtenAt(commit), stats.readInteger(Resources.additionsField), stats.readInteger(Resources.deletionsField),
      files < Resources.commitFilesPageSize ? files : null);
  }

  private static titleOf(commit: JsonReader): string {
    const message: string = commit.readString(Resources.messageField);
    const end: number = message.indexOf(Resources.messageLineSeparator);
    return (end < 0 ? message : message.slice(0, end)).trim();
  }

  private static writerOf(read: JsonReader, avatar: string | null): HostPerson {
    const user: JsonReader | null = read.readNullableObject(Resources.authorField);
    if (!Object.isNull(user))
      return new HostPerson(user.readNonBlankString(Resources.loginField), avatar, GitHubReads.profileOf(user));
    return new HostPerson(read.readObject(Resources.commitField).readObject(Resources.authorField).readNonBlankString(Resources.nameField), null, null);
  }

  private static writtenAt(commit: JsonReader): number {
    return Date.parse(commit.readObject(Resources.authorField).readString(Resources.dateField));
  }

  private static avatarIn(read: JsonReader, field: string): string | null {
    const user: JsonReader | null = read.readNullableObject(field);
    return Object.isNull(user) ? null : user.readNullableString(Resources.avatarUrlField);
  }

  private static personOf(user: JsonReader): HostPerson {
    return new HostPerson(user.readNonBlankString(Resources.loginField), null, GitHubReads.profileOf(user));
  }

  private static checkOf(run: JsonReader): HostCheck {
    return new HostCheck(run.readNonBlankString(Resources.nameField), CheckRunState.of(run), run.readNullableString(Resources.htmlUrlField));
  }

  private static reviewOf(review: JsonReader): ReviewVerdict {
    const login: string | null = review.readNullableObject(Resources.userField)?.readString(Resources.loginField) ?? null;
    const isReviewer: boolean = Resources.reviewerAssociations.includes(review.readString(Resources.authorAssociationField));
    return new ReviewVerdict(isReviewer ? login : null, review.readString(Resources.stateField));
  }
}
