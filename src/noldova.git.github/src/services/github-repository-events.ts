/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import type { IGitHubRepositoryEvents } from "@noldova/git.github.protocol";
import { CheckState, HostRepositoryEvent, HostRepositoryEvents, RepositoryEventKind } from "@noldova/git.hosting.protocol";

import { EventsEnd } from "../enums/events-end.ts";
import { GitHubRateLimitedException } from "../exceptions/github-rate-limited.exception.ts";
import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { CheckRunState } from "../models/check-run-state.ts";
import { EventMark } from "../models/event-mark.ts";
import { FoundEvent } from "../models/found-event.ts";
import { FoundEvents } from "../models/found-events.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { Resources } from "../resources.ts";
import { EventBudget } from "./event-budget.ts";
import { EventRequests } from "./event-requests.ts";
import { GitHubApi } from "./github-api.ts";
import { ReadTurns } from "./read-turns.ts";

export class GitHubRepositoryEvents implements IGitHubRepositoryEvents {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;
  private readonly turns: ReadTurns = new ReadTurns(Resources.listTurns);

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
  }

  public async readAsync(host: string, path: string, kind: RepositoryEventKind, since: string | null, signal: AbortSignal): Promise<HostRepositoryEvents> {
    signal.throwIfAborted();
    const budget: EventBudget = new EventBudget(this.api);
    const token: string | null = await this.turns.takeAsync(false, signal, () => this.tokens.tokenForAsync(host, path, signal, null, t => budget.mayAsk(t)));
    signal.throwIfAborted();
    if (Object.isNull(token))
      return budget.isCut ? GitHubRepositoryEvents.later(budget, since) : HostRepositoryEvents.signedOut();
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (!this.tokens.serves(host) || Object.isNull(repository))
      return HostRepositoryEvents.unseen();
    try {
      const own: string | null = this.tokens.signedInOn(repository.host).find(t => t.token === token)?.login.toLowerCase() ?? null;
      const events: HostRepositoryEvents = await this.readSinceAsync(new EventRequests(this.api, this.turns, budget, repository, token, signal), kind, since, own)
        ?? GitHubRepositoryEvents.later(budget, since);
      signal.throwIfAborted();
      return this.tokens.holds(token) ? events : HostRepositoryEvents.signedOut();
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async readSinceAsync(requests: EventRequests, kind: RepositoryEventKind, since: string | null, own: string | null): Promise<HostRepositoryEvents | null> {
    const shown: JsonReader | null = await requests.readRepositoryAsync();
    if (Object.isNull(shown))
      return requests.isCut ? null : HostRepositoryEvents.unseen();
    const repositoryId: number = GitHubRepositoryEvents.idOf(shown);
    const mark: EventMark | null = Object.isNull(since) ? null : EventMark.parse(since);
    if (Object.isNull(mark) || mark.repositoryId !== repositoryId)
      return await this.startAsync(requests, kind, repositoryId, since);
    const isAboutChecks: boolean = GitHubRepositoryEvents.isAboutChecks(kind);
    const found: FoundEvents = isAboutChecks ? await this.checksAsync(requests, kind, mark) : await this.listedAsync(requests, kind, mark.from);
    if (found.end === EventsEnd.TooMany)
      return await this.startAsync(requests, kind, repositoryId, since);
    if (found.end === EventsEnd.Missing)
      return null;
    const news: readonly FoundEvent[] = [...new Map(found.events.filter(t => mark.isNew(t)).map(t => [t.key, t])).values()].toSorted((a, b) => a.happenedAt - b.happenedAt);
    const batch: readonly FoundEvent[] = GitHubRepositoryEvents.batchOf(news, requests.readsLeft);
    const next: EventMark = isAboutChecks ? mark.afterChecks(batch, found.page, found.readTo) : mark.afterItems(batch, news[batch.length]?.happenedAt ?? null);
    const until: string = next.toText();
    if (until.length > HostRepositoryEvents.maximumUntilLength)
      return await this.startAsync(requests, kind, repositoryId, since);
    const rows: readonly HostRepositoryEvent[] | null = batch.length === 0 ? [] : await this.rowsAsync(requests, batch, repositoryId, own);
    return Object.isNull(rows) ? null : new HostRepositoryEvents(rows, until);
  }

  private async startAsync(requests: EventRequests, kind: RepositoryEventKind, repositoryId: number, since: string | null): Promise<HostRepositoryEvents | null> {
    const isRestarted: boolean = !Object.isNull(since);
    if (GitHubRepositoryEvents.isAboutChecks(kind))
      return new HostRepositoryEvents([], EventMark.startAt(repositoryId, Date.now(), []).toText(), isRestarted);
    const newest: FoundEvents = await this.listedAsync(requests, kind, null);
    if (newest.end === EventsEnd.Missing)
      return isRestarted || requests.isCut ? null : HostRepositoryEvents.unseen();
    const until: string = EventMark.startAt(repositoryId, newest.newestAt, newest.events).toText();
    const isWhole: boolean = newest.end === EventsEnd.Reached && until.length <= HostRepositoryEvents.maximumUntilLength;
    return new HostRepositoryEvents([], isWhole ? until : EventMark.startAt(repositoryId, newest.newestAt + 1, []).toText(), isRestarted);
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
        const ended: readonly (FoundEvent | null)[] = await Promise.all(group.map(t => this.endedAsync(requests, t[0], t[1])));
        if (requests.isCut)
          return new FoundEvents([], EventsEnd.Missing);
        news.push(...ended.filter(t => !Object.isNull(t)).filter(t => t.kind === kind && mark.isNew(t)));
        next += group.length;
        for (const [number] of group)
          readTo = number;
      }
      if (next < unread.length)
        break;
      if (rows.length < Resources.eventsPageSize)
        return new FoundEvents(news, EventsEnd.Reached);
      page++;
      readTo = 0;
    }
    return new FoundEvents(news, EventsEnd.Reached, 0, page, readTo);
  }

  private async endedAsync(requests: EventRequests, number: number, pull: JsonReader): Promise<FoundEvent | null> {
    const commit: string = GitHubApi.read(() => pull.readObject(Resources.headField).readString(Resources.shaField));
    const runs: Map<number, JsonReader> = new Map();
    let total: number | null = null;
    for (let page: number = 1; page <= Resources.eventPages && (Object.isNull(total) || runs.size < total); page++) {
      const answer: JsonReader | null = await requests.readAsync(Resources.formatCheckRunsPath(commit, page));
      if (Object.isNull(answer))
        return null;
      const count: number = GitHubApi.read(() => answer.readInteger(Resources.totalCountField));
      const read: readonly JsonReader[] = GitHubApi.read(() => answer.readObjectArray(Resources.checkRunsField));
      if (read.length === 0 || !Object.isNull(total) && total !== count)
        return null;
      total = count;
      for (const run of read)
        runs.set(GitHubRepositoryEvents.idOf(run), run);
    }
    return runs.size === total ? GitHubApi.read(() => GitHubRepositoryEvents.endedOf(number, commit, pull, [...runs.values()])) : null;
  }

  private async rowsAsync(requests: EventRequests, batch: readonly FoundEvent[], repositoryId: number, own: string | null): Promise<readonly HostRepositoryEvent[] | null> {
    const parents: readonly number[] = GitHubRepositoryEvents.parentsOf(batch);
    const openers: ReadonlyMap<number, string | null> = new Map(await Promise.all(parents.map(async t => [t, await this.openerAsync(requests, t)] as const)));
    const writers: ReadonlySet<string> | null = await this.writersAsync(requests, GitHubRepositoryEvents.actorsOf(batch), repositoryId);
    return Object.isNull(writers) || requests.isCut ? null : batch.map(t => new HostRepositoryEvent(t.id, t.number, t.isPullRequest, t.happenedAt,
      !Object.isNull(t.actor) && writers.has(t.actor), GitHubRepositoryEvents.isBy(t.actor, own),
      GitHubRepositoryEvents.isBy(openers.get(t.number) ?? t.opener, own)));
  }

  private async openerAsync(requests: EventRequests, number: number): Promise<string | null> {
    const item: JsonReader | null = await requests.readAsync(Resources.formatIssueReadPath(number));
    return Object.isNull(item) ? null : GitHubApi.read(() => GitHubRepositoryEvents.loginOf(item));
  }

  private async writersAsync(requests: EventRequests, logins: readonly string[], repositoryId: number): Promise<ReadonlySet<string> | null> {
    const shown: JsonReader | null = await requests.readRepositoryAsync();
    if (Object.isNull(shown) || GitHubRepositoryEvents.idOf(shown) !== repositoryId)
      return null;
    if (!GitHubApi.read(() => shown.readNullableObject(Resources.permissionsField)?.readBoolean(Resources.pushField) ?? false))
      return new Set();
    const writers: readonly (string | null)[] = await Promise.all(logins.map(async login => {
      const answer: JsonReader | null = await requests.readAsync(Resources.formatPermissionPath(login));
      return !Object.isNull(answer) && GitHubApi.read(() => Resources.writingPermissions.includes(answer.readString(Resources.permissionField))) ? login : null;
    }));
    return new Set(writers.filter(t => !Object.isNull(t)));
  }

  private static later(budget: EventBudget, since: string | null): HostRepositoryEvents {
    if (Object.isNull(since))
      throw new GitHubRateLimitedException(budget.waitsUntil, false);
    return new HostRepositoryEvents([], since);
  }

  private static isAboutChecks(kind: RepositoryEventKind): boolean {
    return kind === RepositoryEventKind.ChecksPassed || kind === RepositoryEventKind.ChecksFailed;
  }

  private static hasRoom(requests: EventRequests, news: readonly FoundEvent[]): boolean {
    const group: number = Resources.listTurns * Resources.eventPages;
    return requests.readsLeft >= 2 + group + news.length + Resources.listTurns;
  }

  private static batchOf(news: readonly FoundEvent[], reads: number): readonly FoundEvent[] {
    let length: number = Math.min(news.length, HostRepositoryEvents.maximumRows);
    while (GitHubRepositoryEvents.readsOf(news.slice(0, length)) > reads)
      length--;
    return news.slice(0, length);
  }

  private static readsOf(batch: readonly FoundEvent[]): number {
    return batch.length === 0 ? 0 : 1 + GitHubRepositoryEvents.parentsOf(batch).length + GitHubRepositoryEvents.actorsOf(batch).length;
  }

  private static parentsOf(batch: readonly FoundEvent[]): readonly number[] {
    return [...new Set(batch.filter(t => t.kind === RepositoryEventKind.Commented).map(t => t.number))];
  }

  private static actorsOf(batch: readonly FoundEvent[]): readonly string[] {
    return [...new Set(batch.flatMap(t => Object.isNull(t.actor) ? [] : [t.actor]))];
  }

  private static isBy(login: string | null, own: string | null): boolean {
    return !Object.isNull(login) && login.toLowerCase() === own;
  }

  private static idOf(row: JsonReader): number {
    return GitHubApi.read(() => row.readInteger(Resources.idField));
  }

  private static openedOf(item: JsonReader, isPullRequest: boolean): FoundEvent {
    const number: number = item.readInteger(Resources.numberField);
    const opener: string | null = GitHubRepositoryEvents.loginOf(item);
    return new FoundEvent(isPullRequest ? RepositoryEventKind.PullRequestOpened : RepositoryEventKind.IssueOpened, Resources.formatItemEventId(number), number,
      isPullRequest, Date.parse(item.readString(Resources.createdAtField)), opener, opener);
  }

  private static commentOf(path: string, comment: JsonReader): FoundEvent | null {
    const url: string = comment.readString(Resources.htmlUrlField);
    const number: number = Number(Resources.itemUrlPattern.exec(url)?.[1] ?? 0);
    return number === 0 ? null : new FoundEvent(RepositoryEventKind.Commented, Resources.formatCommentEventId(path, comment.readInteger(Resources.idField)), number,
      Resources.pullUrlPattern.test(url), Date.parse(comment.readString(Resources.createdAtField)), GitHubRepositoryEvents.loginOf(comment), null);
  }

  private static endedOf(number: number, commit: string, pull: JsonReader, runs: readonly JsonReader[]): FoundEvent | null {
    const states: readonly CheckState[] = runs.map(CheckRunState.of);
    const isFailed: boolean = states.includes(CheckState.Failed);
    if (states.some(t => t === CheckState.Queued || t === CheckState.Running) || !isFailed && !states.includes(CheckState.Succeeded))
      return null;
    const finishedAt: number = Math.max(...runs.map(t => Date.parse(t.readString(Resources.completedAtField))));
    const opener: string | null = GitHubRepositoryEvents.loginOf(pull);
    return new FoundEvent(isFailed ? RepositoryEventKind.ChecksFailed : RepositoryEventKind.ChecksPassed,
      Resources.formatChecksEventId(number, commit, finishedAt), number, true, finishedAt, opener, opener, Resources.formatChecksKey(number, commit));
  }

  private static loginOf(item: JsonReader): string | null {
    return item.readNullableObject(Resources.userField)?.readNonBlankString(Resources.loginField) ?? null;
  }
}
