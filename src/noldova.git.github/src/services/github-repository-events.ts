/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import type { IGitHubRepositoryEvents } from "@noldova/git.github.protocol";
import {
  ActorsCheckState, CheckState, HostActorsCheck, HostRepositoryEvent, HostRepositoryEvents, RepositoryEventKind, RepositoryEventsRestart
} from "@noldova/git.hosting.protocol";

import { EventsEnd } from "../enums/events-end.ts";
import { GitHubRateLimitedException } from "../exceptions/github-rate-limited.exception.ts";
import type { IGitHubEventTokens } from "../interfaces/i-github-event-tokens.ts";
import type { AccountChoice } from "../models/account-choice.ts";
import { CheckRunState } from "../models/check-run-state.ts";
import { CommitChecks } from "../models/commit-checks.ts";
import { CommitStatusState } from "../models/commit-status-state.ts";
import { EventActor } from "../models/event-actor.ts";
import { EventMark } from "../models/event-mark.ts";
import { FoundEvent } from "../models/found-event.ts";
import { FoundEvents } from "../models/found-events.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { WholeList } from "../models/whole-list.ts";
import { Resources } from "../resources.ts";
import { EventBudget } from "./event-budget.ts";
import { EventRequests } from "./event-requests.ts";
import { GitHubApi } from "./github-api.ts";
import { KeyringWait } from "./keyring-wait.ts";
import { ReadTurns } from "./read-turns.ts";

export class GitHubRepositoryEvents implements IGitHubRepositoryEvents {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubEventTokens;
  private readonly patience: number;
  private readonly turns: ReadTurns = new ReadTurns(Resources.listTurns);

  public constructor(api: GitHubApi, tokens: IGitHubEventTokens, patience: number = Resources.keyringPatience) {
    this.api = api;
    this.tokens = tokens;
    this.patience = patience;
  }

  public readAsync(host: string, path: string, kind: RepositoryEventKind, since: string | null, signal: AbortSignal): Promise<HostRepositoryEvents> {
    return this.askAsync(host, path, signal, HostRepositoryEvents.signedOut(), HostRepositoryEvents.unseen(), t => this.readSinceAsync(t, kind, since),
      t => GitHubRepositoryEvents.later(t, since), t => !t.isVisible);
  }

  public async checkActorsAsync(host: string, path: string, repositoryId: string, accountId: string, actorIds: readonly string[],
    signal: AbortSignal): Promise<HostActorsCheck> {
    const ids: readonly string[] = [...actorIds];
    if (ids.length === 0 || ids.length > HostActorsCheck.maximumActors || new Set(ids).size !== ids.length || !ids.every(t => Resources.actorIdPattern.test(t)))
      throw GitHubApi.failure(FailureCode.InvalidParams, Resources.actorIdsMessage);
    return await this.askAsync(host, path, signal, new HostActorsCheck(ActorsCheckState.SignedOut), new HostActorsCheck(ActorsCheckState.NotVisible),
      t => this.checkAsync(t, repositoryId, accountId, ids), t => GitHubRepositoryEvents.refuseNow(t),
      t => t.state === ActorsCheckState.NotVisible);
  }

  // Asks with the repository's account and one budget of requests; `later` answers for an ask that a low limit, an answer GitHub didn't give in full, or a
  // change of the repository or its account meanwhile ended. It answers only when the account would be the same with every kept sign-in read, and rejects with
  // the reason otherwise: when the choice has a doubt, at its start or its end, and, while one isn't read, when its account doesn't see the repository, whatever the answer says of it, and another could.
  private async askAsync<T>(host: string, path: string, signal: AbortSignal, signedOut: T, unseen: T, ask: (requests: EventRequests) => Promise<T | null>,
    later: (budget: EventBudget) => T, isUnseen: (answer: T) => boolean): Promise<T> {
    await KeyringWait.untilAsync(this.tokens.restored, this.patience, signal);
    const budget: EventBudget = new EventBudget(this.api);
    const chooseAsync = (): Promise<AccountChoice> => this.turns.takeAsync(false, signal, () => this.tokens.chooseAsync(host, path, signal, t => budget.mayAsk(t)));
    const { token, doubt, unread }: AccountChoice = await chooseAsync();
    signal.throwIfAborted();
    GitHubRepositoryEvents.refuseUnread(doubt);
    if (Object.isNull(token))
      return budget.isCut ? later(budget) : signedOut;
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (!this.tokens.serves(host) || Object.isNull(repository)) {
      GitHubRepositoryEvents.refuseUnread(unread);
      return unseen;
    }
    try {
      const requests: EventRequests = new EventRequests(this.api, this.turns, budget, repository, token, signal);
      const answer: T | null = await ask(requests);
      const last: AccountChoice = await chooseAsync();
      signal.throwIfAborted();
      GitHubRepositoryEvents.refuseUnread(last.doubt);
      if (!this.tokens.holds(token))
        return signedOut;
      if (last.token !== token || Object.isNull(answer))
        return later(budget);
      if (requests.isHidden || isUnseen(answer))
        GitHubRepositoryEvents.refuseUnread(last.unread);
      return answer;
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async readSinceAsync(requests: EventRequests, kind: RepositoryEventKind, since: string | null): Promise<HostRepositoryEvents | null> {
    const shown: JsonReader | null = await requests.readRepositoryAsync();
    if (Object.isNull(shown))
      return requests.isCut ? null : HostRepositoryEvents.unseen();
    const events: HostRepositoryEvents | null = await this.eventsAsync(requests, kind, since, shown);
    return events?.isVisible === true && !await GitHubRepositoryEvents.isStillAsync(requests, shown) ? null : events;
  }

  private async eventsAsync(requests: EventRequests, kind: RepositoryEventKind, since: string | null, shown: JsonReader): Promise<HostRepositoryEvents | null> {
    const accountId: number | null = await GitHubRepositoryEvents.accountIdAsync(requests);
    if (Object.isNull(accountId))
      return null;
    const repositoryId: number = GitHubRepositoryEvents.idOf(shown);
    const startAsync = (restart: RepositoryEventsRestart | null): Promise<HostRepositoryEvents | null> => this.startAsync(requests, kind, repositoryId, accountId, restart);
    if (Object.isNull(since))
      return await startAsync(null);
    const kept: EventMark | null = EventMark.parse(since);
    if (Object.isNull(kept))
      return await startAsync(RepositoryEventsRestart.UnknownPlace);
    if (kept.repositoryId !== repositoryId)
      return await startAsync(RepositoryEventsRestart.OtherRepository);
    if ((kept.accountId ?? accountId) !== accountId)
      return await startAsync(RepositoryEventsRestart.OtherAccount);
    const mark: EventMark = kept.withAccount(accountId);
    const isAboutChecks: boolean = GitHubRepositoryEvents.isAboutChecks(kind);
    const found: FoundEvents = isAboutChecks ? await this.checksAsync(requests, kind, mark) : await this.listedAsync(requests, kind, mark.from);
    if (found.end === EventsEnd.TooMany)
      return await startAsync(RepositoryEventsRestart.TooManyEvents);
    if (found.end === EventsEnd.Missing)
      return null;
    const news: readonly FoundEvent[] = [...new Map(found.events.filter(t => mark.isNew(t)).map(t => [t.key, t])).values()].toSorted((a, b) => a.happenedAt - b.happenedAt);
    const batch: readonly FoundEvent[] = GitHubRepositoryEvents.batchOf(news, requests.readsLeft);
    const next: EventMark = isAboutChecks ? mark.afterChecks(batch, found.page, found.readTo, found.reopened) : mark.afterItems(batch, news[batch.length]?.happenedAt ?? null);
    const until: string = next.toText();
    if (until.length > HostRepositoryEvents.maximumUntilLength)
      return await startAsync(RepositoryEventsRestart.PlaceTooLong);
    const rows: readonly HostRepositoryEvent[] | null = batch.length === 0 ? [] : await this.rowsAsync(requests, batch, shown, accountId);
    return Object.isNull(rows) ? null : GitHubRepositoryEvents.answerOf(rows, until, null, repositoryId, accountId);
  }

  private async startAsync(requests: EventRequests, kind: RepositoryEventKind, repositoryId: number, accountId: number,
    restart: RepositoryEventsRestart | null): Promise<HostRepositoryEvents | null> {
    const startAt = (from: number, events: readonly FoundEvent[]): string => EventMark.startAt(repositoryId, accountId, from, events).toText();
    if (GitHubRepositoryEvents.isAboutChecks(kind))
      return GitHubRepositoryEvents.answerOf([], startAt(Date.now(), []), restart, repositoryId, accountId);
    const newest: FoundEvents = await this.listedAsync(requests, kind, null);
    if (newest.end === EventsEnd.Missing)
      return !Object.isNull(restart) || requests.isCut ? null : HostRepositoryEvents.unseen();
    const until: string = startAt(newest.newestAt, newest.events);
    const isWhole: boolean = newest.end === EventsEnd.Reached && until.length <= HostRepositoryEvents.maximumUntilLength;
    return GitHubRepositoryEvents.answerOf([], isWhole ? until : startAt(newest.newestAt + 1, []), restart, repositoryId, accountId);
  }

  private async checkAsync(requests: EventRequests, repositoryId: string, accountId: string, actorIds: readonly string[]): Promise<HostActorsCheck | null> {
    const shown: JsonReader | null = await requests.readRepositoryAsync();
    const readerId: number | null = await GitHubRepositoryEvents.accountIdAsync(requests);
    if (Object.isNull(readerId))
      return null;
    if (String(readerId) !== accountId)
      return new HostActorsCheck(ActorsCheckState.OtherAccount);
    if (Object.isNull(shown))
      return new HostActorsCheck(ActorsCheckState.NotVisible);
    if (String(GitHubRepositoryEvents.idOf(shown)) !== repositoryId)
      return new HostActorsCheck(ActorsCheckState.OtherRepository);
    const writes: readonly boolean[] = GitHubRepositoryEvents.canPush(shown) ? await Promise.all(actorIds.map(t => this.isWriterAsync(requests, Number(t)))) : [];
    return requests.isCut || !await GitHubRepositoryEvents.isStillAsync(requests, shown) ? null
      : new HostActorsCheck(ActorsCheckState.Checked, actorIds.filter((_, index) => writes[index]));
  }

  // Asks for the person's login first, since GitHub answers what a person may do only by login, and one can change hands.
  private async isWriterAsync(requests: EventRequests, id: number): Promise<boolean> {
    const user: JsonReader | null = await requests.readUserAsync(id);
    if (Object.isNull(user))
      return false;
    const actor: EventActor = GitHubApi.read(() => EventActor.of(user));
    const canWrite: boolean | null = actor.id === id ? await this.canWriteAsync(requests, actor) : null;
    if (Object.isNull(canWrite))
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.unreadableAnswerMessage);
    return canWrite;
  }

  private async listedAsync(requests: EventRequests, kind: RepositoryEventKind, from: number | null): Promise<FoundEvents> {
    switch (kind) {
      case RepositoryEventKind.IssueOpened:
        return await this.pagesAsync(requests, Resources.newestIssuesPath, from,
          t => t.hasField(Resources.pullRequestField) ? null : GitHubRepositoryEvents.openedOf(t, false));
      case RepositoryEventKind.PullRequestOpened:
        return await this.pagesAsync(requests, Resources.newestPullsPath, from, t => GitHubRepositoryEvents.openedOf(t, true));
      default: {
        const parts: readonly FoundEvents[] = await Promise.all([Resources.issuesPath, Resources.pullsPath].map(path =>
          this.pagesAsync(requests, Resources.formatNewestCommentsPath(path), from, t => GitHubRepositoryEvents.commentOf(path, t))));
        return Object.isNull(from) ? FoundEvents.newestOf(parts) : FoundEvents.joined(parts);
      }
    }
  }

  private async pagesAsync(requests: EventRequests, path: string, from: number | null, eventOf: (row: JsonReader) => FoundEvent | null): Promise<FoundEvents> {
    const events: FoundEvent[] = [];
    let newestAt: number = 0;
    for (let page: number = 1; ; page++) {
      const answer: JsonReader | null = await requests.readAsync(Resources.formatPagePath(path, page));
      if (Object.isNull(answer))
        return new FoundEvents([], EventsEnd.Missing);
      const rows: readonly JsonReader[] = GitHubApi.read(() => answer.readObjectArray(Resources.itemsField));
      const times: readonly number[] = GitHubApi.read(() => rows.map(t => Date.parse(t.readString(Resources.createdAtField))));
      newestAt = Math.max(newestAt, ...times);
      const oldestRead: number = from ?? newestAt;
      if (page > Resources.eventPages && times.some(t => t >= oldestRead))
        return new FoundEvents([], EventsEnd.TooMany, newestAt);
      events.push(...GitHubApi.read(() => rows.map(eventOf)).filter(t => !Object.isNull(t)));
      if (rows.length < Resources.eventsPageSize || Math.min(...times) < oldestRead)
        return new FoundEvents(events, EventsEnd.Reached, newestAt);
    }
  }

  private async checksAsync(requests: EventRequests, kind: RepositoryEventKind, mark: EventMark): Promise<FoundEvents> {
    const news: FoundEvent[] = [];
    const reopened: string[] = [];
    let { page, readTo }: EventMark = mark;
    while (GitHubRepositoryEvents.hasRoom(requests, news)) {
      const answer: JsonReader | null = await requests.readAsync(Resources.formatPagePath(Resources.eventPullsPath, page));
      if (Object.isNull(answer))
        return new FoundEvents([], EventsEnd.Missing);
      const rows: readonly JsonReader[] = GitHubApi.read(() => answer.readObjectArray(Resources.itemsField));
      const unread: readonly (readonly [number, JsonReader])[] = GitHubApi.read(() => rows.map(t => [t.readInteger(Resources.numberField), t] as const))
        .filter(t => t[0] > readTo).toSorted((a, b) => a[0] - b[0]);
      let next: number = 0;
      while (next < unread.length && GitHubRepositoryEvents.hasRoom(requests, news)) {
        const group: readonly (readonly [number, JsonReader])[] = unread.slice(next, next + Resources.listTurns);
        const read: readonly (CommitChecks | null)[] = await Promise.all(group.map(t => this.commitChecksAsync(requests, t[0], t[1])));
        if (requests.isCut)
          return new FoundEvents([], EventsEnd.Missing);
        const whole: readonly CommitChecks[] = read.filter(t => !Object.isNull(t));
        news.push(...whole.map(t => t.result).filter(t => !Object.isNull(t)).filter(t => t.kind === kind && mark.isNew(t)));
        reopened.push(...whole.filter(t => t.reopens(kind)).map(t => t.key));
        next += group.length;
        for (const [number] of group)
          readTo = number;
      }
      if (next < unread.length)
        break;
      if (rows.length < Resources.eventsPageSize)
        return new FoundEvents(news, EventsEnd.Reached, 0, 1, 0, reopened);
      page++;
      readTo = 0;
    }
    return new FoundEvents(news, EventsEnd.Reached, 0, page, readTo, reopened);
  }

  // The checks of the pull request's newest commit, or null while GitHub doesn't give them in full.
  private async commitChecksAsync(requests: EventRequests, number: number, pull: JsonReader): Promise<CommitChecks | null> {
    const commit: string = GitHubApi.read(() => pull.readObject(Resources.headField).readString(Resources.shaField));
    const runs: WholeList | null = await this.wholeAsync(requests, Resources.checkRunsField, Resources.eventPages, t => Resources.formatCheckRunsPath(commit, t));
    if (Object.isNull(runs))
      return null;
    if (GitHubApi.read(() => runs.rows.map(CheckRunState.of)).some(t => GitHubRepositoryEvents.isWaiting(t)))
      return new CommitChecks(Resources.formatChecksKey(number, commit), null, true);
    const statuses: WholeList | null = await this.wholeAsync(requests, Resources.statusesField, Resources.eventCheckPages - runs.pages,
      t => Resources.formatCommitStatusPath(commit, t));
    return Object.isNull(statuses) ? null : GitHubApi.read(() => GitHubRepositoryEvents.checksOf(number, commit, pull, runs.rows, statuses.rows));
  }

  // Every row of a commit's list, or null while GitHub doesn't give as many as it counts, or counts other ones on another page.
  private async wholeAsync(requests: EventRequests, field: string, pages: number, pathOf: (page: number) => string): Promise<WholeList | null> {
    const rows: Map<number, JsonReader> = new Map();
    let total: number | null = null;
    for (let page: number = 1; page <= pages; page++) {
      const answer: JsonReader | null = await requests.readAsync(pathOf(page));
      if (Object.isNull(answer))
        return null;
      const count: number = GitHubApi.read(() => answer.readInteger(Resources.totalCountField));
      const read: readonly JsonReader[] = GitHubApi.read(() => answer.readObjectArray(field));
      if (read.length === 0 && count > 0 || !Object.isNull(total) && total !== count)
        return null;
      total = count;
      for (const row of read)
        rows.set(GitHubRepositoryEvents.idOf(row), row);
      if (rows.size >= count)
        return rows.size === count ? new WholeList([...rows.values()], page) : null;
    }
    return null;
  }

  private async rowsAsync(requests: EventRequests, batch: readonly FoundEvent[], shown: JsonReader, accountId: number): Promise<readonly HostRepositoryEvent[] | null> {
    const repositoryId: number = GitHubRepositoryEvents.idOf(shown);
    const parents: ReadonlyMap<number, FoundEvent | null> = new Map(await Promise.all(GitHubRepositoryEvents.parentsOf(batch)
      .map(async t => [t.number, await this.parentAsync(requests, t)] as const)));
    const writers: ReadonlySet<number> = GitHubRepositoryEvents.canPush(shown) ? await this.writersAsync(requests, GitHubRepositoryEvents.peopleOf(batch)) : new Set<number>();
    if (requests.isCut)
      return null;
    return batch.map(t => {
      const item: FoundEvent | null = t.kind === RepositoryEventKind.Commented ? parents.get(t.number) ?? null : t;
      return new HostRepositoryEvent(t.id, t.number, t.isPullRequest, t.happenedAt, t.actor?.isPerson === true && writers.has(t.actor.id), t.actor?.id === accountId,
        item?.opener?.id === accountId, undefined, Object.isNull(t.actor) ? null : String(t.actor.id), t.isPullRequest && item?.headRepositoryId !== repositoryId);
    });
  }

  // The issue or pull request a comment was made on, which only a pull request's own path says the branch of.
  private async parentAsync(requests: EventRequests, comment: FoundEvent): Promise<FoundEvent | null> {
    const item: JsonReader | null = await requests.readAsync(comment.isPullRequest ? Resources.formatPullReadPath(comment.number) : Resources.formatIssueReadPath(comment.number));
    return Object.isNull(item) ? null : GitHubApi.read(() => GitHubRepositoryEvents.openedOf(item, comment.isPullRequest));
  }

  private async writersAsync(requests: EventRequests, actors: readonly EventActor[]): Promise<ReadonlySet<number>> {
    const writes: readonly (boolean | null)[] = await Promise.all(actors.map(t => this.canWriteAsync(requests, t)));
    return new Set(actors.filter((_, index) => writes[index] === true).map(t => t.id));
  }

  // Whether the actor is a person who can write, or null when GitHub doesn't say what it is or doesn't confirm that person, as when somebody else has the login
  // by now. A bot, an app or an organization is no person, so it isn't asked about.
  private async canWriteAsync(requests: EventRequests, actor: EventActor): Promise<boolean | null> {
    if (!actor.isPerson)
      return Object.isNull(actor.type) ? null : false;
    const answer: JsonReader | null = await requests.readAsync(Resources.formatPermissionPath(actor.login));
    if (Object.isNull(answer))
      return false;
    return GitHubApi.read(() => {
      const user: EventActor | null = EventActor.userOf(answer);
      return user?.id === actor.id && user.isPerson ? Resources.writingPermissions.includes(answer.readString(Resources.permissionField)) : null;
    });
  }

  // The id of the account that reads, or null once a low limit ended the ask; GitHub knows every account it takes a token of, so no other answer lacks it.
  private static async accountIdAsync(requests: EventRequests): Promise<number | null> {
    const account: JsonReader | null = await requests.readAccountAsync();
    if (!Object.isNull(account))
      return GitHubRepositoryEvents.idOf(account);
    if (requests.isCut)
      return null;
    throw GitHubApi.failure(FailureCode.Unavailable, Resources.unreadableAnswerMessage);
  }

  // Whether the address still leads to the repository read before every other request, with the same right to push. The other answers don't name the repository
  // they are about, so none of them holds unless this comes after them.
  private static async isStillAsync(requests: EventRequests, shown: JsonReader): Promise<boolean> {
    const now: JsonReader | null = await requests.readRepositoryAsync();
    return !Object.isNull(now) && GitHubRepositoryEvents.idOf(now) === GitHubRepositoryEvents.idOf(shown)
      && GitHubRepositoryEvents.canPush(now) === GitHubRepositoryEvents.canPush(shown);
  }

  private static canPush(repository: JsonReader): boolean {
    return GitHubApi.read(() => repository.readNullableObject(Resources.permissionsField)?.readBoolean(Resources.pushField) ?? false);
  }

  private static answerOf(rows: readonly HostRepositoryEvent[], until: string, restart: RepositoryEventsRestart | null, repositoryId: number,
    accountId: number): HostRepositoryEvents {
    return new HostRepositoryEvents(rows, until, !Object.isNull(restart), true, true, undefined, restart, String(repositoryId), String(accountId));
  }

  // The same place without events, for the repository and account the place names; without them, as for a first read, there is nothing to answer yet.
  private static later(budget: EventBudget, since: string | null): HostRepositoryEvents {
    const mark: EventMark | null = Object.isNull(since) ? null : EventMark.parse(since);
    if (Object.isNull(since) || Object.isNull(mark) || Object.isNull(mark.accountId))
      return GitHubRepositoryEvents.refuseNow(budget);
    return GitHubRepositoryEvents.answerOf([], since, null, mark.repositoryId, mark.accountId);
  }

  private static refuseUnread(reason: string | null): void {
    if (!Object.isNull(reason))
      throw GitHubApi.failure(FailureCode.Unavailable, reason);
  }

  private static refuseNow(budget: EventBudget): never {
    throw budget.isCut ? new GitHubRateLimitedException(budget.waitsUntil, false) : GitHubApi.failure(FailureCode.Unavailable, Resources.changedMeanwhileMessage);
  }

  private static isAboutChecks(kind: RepositoryEventKind): boolean {
    return kind === RepositoryEventKind.ChecksPassed || kind === RepositoryEventKind.ChecksFailed;
  }

  private static hasRoom(requests: EventRequests, news: readonly FoundEvent[]): boolean {
    const group: number = Resources.listTurns * Resources.eventCheckPages;
    return requests.readsLeft >= 2 + group + news.length + Resources.listTurns;
  }

  private static batchOf(news: readonly FoundEvent[], reads: number): readonly FoundEvent[] {
    let length: number = Math.min(news.length, HostRepositoryEvents.maximumRows);
    while (GitHubRepositoryEvents.readsOf(news.slice(0, length)) > reads)
      length--;
    return news.slice(0, length);
  }

  private static readsOf(batch: readonly FoundEvent[]): number {
    return batch.length === 0 ? 0 : 1 + GitHubRepositoryEvents.parentsOf(batch).length + GitHubRepositoryEvents.peopleOf(batch).length;
  }

  private static parentsOf(batch: readonly FoundEvent[]): readonly FoundEvent[] {
    return [...new Map(batch.filter(t => t.kind === RepositoryEventKind.Commented).map(t => [t.number, t])).values()];
  }

  // The people the rows name, one with both logins when a rename fell between two rows, so no row's result hangs on their order.
  private static peopleOf(batch: readonly FoundEvent[]): readonly EventActor[] {
    return [...new Map(batch.flatMap(t => t.actor?.isPerson === true ? [[`${t.actor.id}${Resources.repositoryPathSeparator}${t.actor.login}`, t.actor] as const] : [])).values()];
  }

  private static idOf(row: JsonReader): number {
    return GitHubApi.read(() => row.readInteger(Resources.idField));
  }

  private static openedOf(item: JsonReader, isPullRequest: boolean): FoundEvent {
    const number: number = item.readInteger(Resources.numberField);
    const opener: EventActor | null = EventActor.userOf(item);
    return new FoundEvent(isPullRequest ? RepositoryEventKind.PullRequestOpened : RepositoryEventKind.IssueOpened, Resources.formatItemEventId(number), number,
      isPullRequest, Date.parse(item.readString(Resources.createdAtField)), opener, opener,
      isPullRequest ? GitHubRepositoryEvents.headRepositoryOf(item) : null);
  }

  private static commentOf(path: string, comment: JsonReader): FoundEvent | null {
    const url: string = comment.readString(Resources.htmlUrlField);
    const number: number = Number(Resources.itemUrlPattern.exec(url)?.[1] ?? 0);
    return number === 0 ? null : new FoundEvent(RepositoryEventKind.Commented, Resources.formatCommentEventId(path, comment.readInteger(Resources.idField)), number,
      Resources.pullUrlPattern.test(url), Date.parse(comment.readString(Resources.createdAtField)), EventActor.userOf(comment), null, null);
  }

  private static checksOf(number: number, commit: string, pull: JsonReader, runs: readonly JsonReader[], statuses: readonly JsonReader[]): CommitChecks {
    const key: string = Resources.formatChecksKey(number, commit);
    const states: readonly CheckState[] = [...runs.map(CheckRunState.of), ...statuses.map(CommitStatusState.of)];
    const isFailed: boolean = states.includes(CheckState.Failed);
    const isWaiting: boolean = states.some(t => GitHubRepositoryEvents.isWaiting(t));
    if (isWaiting || !isFailed && !states.includes(CheckState.Succeeded))
      return new CommitChecks(key, null, isWaiting);
    const setAt = (rows: readonly JsonReader[]): readonly number[] => rows.map(t => Date.parse(t.readString(Resources.updatedAtField)));
    // A service may set a successful status again, or a first one late, without any check having run again.
    const renewedAt: number = Math.max(0, ...runs.map(t => Date.parse(t.readString(Resources.completedAtField))),
      ...setAt(statuses.filter(t => CommitStatusState.of(t) === CheckState.Failed)));
    const finishedAt: number = Math.max(renewedAt, ...setAt(statuses));
    const opener: EventActor | null = EventActor.userOf(pull);
    return new CommitChecks(key, new FoundEvent(isFailed ? RepositoryEventKind.ChecksFailed : RepositoryEventKind.ChecksPassed,
      Resources.formatChecksEventId(number, commit, finishedAt), number, true, finishedAt, opener, opener,
      GitHubRepositoryEvents.headRepositoryOf(pull), key, renewedAt), false);
  }

  private static isWaiting(state: CheckState): boolean {
    return state === CheckState.Queued || state === CheckState.Running;
  }

  private static headRepositoryOf(pull: JsonReader): number | null {
    return pull.readObject(Resources.headField).readNullableObject(Resources.repoField)?.readInteger(Resources.idField) ?? null;
  }
}
