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

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { CheckRunState } from "../models/check-run-state.ts";
import { FoundEvent } from "../models/found-event.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { Resources } from "../resources.ts";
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

  public async readAsync(host: string, path: string, kind: RepositoryEventKind, since: number | null, signal: AbortSignal): Promise<HostRepositoryEvents> {
    const token: string | null = await this.tokens.tokenForAsync(host, path, signal);
    if (Object.isNull(token))
      return HostRepositoryEvents.signedOut();
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (!this.tokens.serves(host) || Object.isNull(repository))
      return HostRepositoryEvents.unseen();
    try {
      const events: HostRepositoryEvents = await this.readSinceAsync(repository, kind, since, token, signal);
      return this.tokens.holds(token) ? events : HostRepositoryEvents.signedOut();
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async readSinceAsync(repository: GitHubRepository, kind: RepositoryEventKind, since: number | null, token: string,
    signal: AbortSignal): Promise<HostRepositoryEvents> {
    const isAboutChecks: boolean = kind === RepositoryEventKind.ChecksPassed || kind === RepositoryEventKind.ChecksFailed;
    const start: number | null = since ?? await this.startAsync(repository, token, signal);
    const found: readonly FoundEvent[] | null = Object.isNull(start) ? null : isAboutChecks ? await this.checksAsync(repository, token, signal)
      : await this.itemsAsync(repository, kind === RepositoryEventKind.Commented, start, token, signal);
    if (Object.isNull(start) || Object.isNull(found))
      return HostRepositoryEvents.unseen();
    const later: readonly FoundEvent[] = found.filter(t => t.happenedAt > start).toSorted((a, b) => a.happenedAt - b.happenedAt);
    const rows: readonly FoundEvent[] = Object.isNull(since) ? [] : later.filter(t => t.kind === kind).slice(-HostRepositoryEvents.maximumRows);
    return new HostRepositoryEvents(await this.rowsAsync(repository, rows, token, signal), later.at(-1)?.happenedAt ?? start);
  }

  private async startAsync(repository: GitHubRepository, token: string, signal: AbortSignal): Promise<number | null> {
    const newest: readonly JsonReader[] | null = await this.listAsync(repository, Resources.formatChangedItemsPath(null), token, signal);
    return Object.isNull(newest) ? null
      : GitHubApi.read(() => newest.reduce((latest, t) => Math.max(latest, Date.parse(t.readString(Resources.updatedAtField))), 0));
  }

  private async itemsAsync(repository: GitHubRepository, isAboutComments: boolean, since: number, token: string,
    signal: AbortSignal): Promise<readonly FoundEvent[] | null> {
    const items: readonly JsonReader[] | null = await this.listAsync(repository, Resources.formatChangedItemsPath(since), token, signal);
    if (Object.isNull(items))
      return null;
    const opened: readonly FoundEvent[] = GitHubApi.read(() => items.map(GitHubRepositoryEvents.openedOf));
    if (!isAboutComments || opened.length === 0)
      return opened;
    const openers: ReadonlyMap<number, string | null> = new Map(opened.map(t => [t.number, t.opener]));
    const comments: readonly (readonly FoundEvent[])[] = await Promise.all([Resources.issuesPath, Resources.pullsPath].map(async path => {
      const read: readonly JsonReader[] = await this.listAsync(repository, Resources.formatCommentsSincePath(path, since), token, signal) ?? [];
      return GitHubApi.read(() => read.flatMap(t => GitHubRepositoryEvents.commentOf(path, t, openers)));
    }));
    return comments.flat();
  }

  private async checksAsync(repository: GitHubRepository, token: string, signal: AbortSignal): Promise<readonly FoundEvent[] | null> {
    const pulls: readonly JsonReader[] | null = await this.listAsync(repository, Resources.eventPullsPath, token, signal);
    if (Object.isNull(pulls))
      return null;
    const ended: readonly (FoundEvent | null)[] = await Promise.all(pulls.map(t =>
      this.turns.takeAsync(false, signal, () => this.endedAsync(repository, t, token, signal))));
    return ended.filter(t => !Object.isNull(t));
  }

  private async endedAsync(repository: GitHubRepository, pull: JsonReader, token: string, signal: AbortSignal): Promise<FoundEvent | null> {
    const commit: string = GitHubApi.read(() => pull.readObject(Resources.headField).readString(Resources.shaField));
    const runs: JsonReader[] = [];
    for (let page: number = 1, total: number = 1; runs.length < total; page++) {
      const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatCheckRunsPath(commit, page)), token, signal);
      const read: readonly JsonReader[] = Object.isNull(answer) ? [] : GitHubApi.read(() => answer.readObjectArray(Resources.checkRunsField));
      if (Object.isNull(answer) || read.length === 0)
        break;
      total = GitHubApi.read(() => answer.readInteger(Resources.totalCountField));
      runs.push(...read);
    }
    return GitHubApi.read(() => {
      const states: readonly CheckState[] = runs.map(CheckRunState.of);
      const isFailed: boolean = states.includes(CheckState.Failed);
      if (states.some(t => t === CheckState.Queued || t === CheckState.Running) || !isFailed && !states.includes(CheckState.Succeeded))
        return null;
      const finishedAt: number = Math.max(...runs.map(t => Date.parse(t.readString(Resources.completedAtField))));
      const number: number = pull.readInteger(Resources.numberField);
      const opener: string | null = GitHubRepositoryEvents.loginOf(pull);
      return new FoundEvent(isFailed ? RepositoryEventKind.ChecksFailed : RepositoryEventKind.ChecksPassed,
        Resources.formatChecksEventId(number, commit, finishedAt), number, true, finishedAt, opener, opener);
    });
  }

  private async rowsAsync(repository: GitHubRepository, found: readonly FoundEvent[], token: string, signal: AbortSignal): Promise<readonly HostRepositoryEvent[]> {
    const own: string | undefined = this.tokens.signedInOn(repository.host).find(t => t.token === token)?.login.toLowerCase();
    const actors: readonly string[] = [...new Set(found.flatMap(t => Object.isNull(t.actor) ? [] : [t.actor]))];
    const writers: ReadonlySet<string> = actors.length === 0 ? new Set() : await this.writersAsync(repository, actors, token, signal);
    return found.map(t => new HostRepositoryEvent(t.id, t.number, t.isPullRequest, t.happenedAt, !Object.isNull(t.actor) && writers.has(t.actor),
      !Object.isUndefined(own) && t.actor?.toLowerCase() === own, !Object.isUndefined(own) && t.opener?.toLowerCase() === own));
  }

  private async writersAsync(repository: GitHubRepository, logins: readonly string[], token: string, signal: AbortSignal): Promise<ReadonlySet<string>> {
    const read: JsonReader | null = await this.api.getAsync(repository.host, repository.path, token, signal);
    if (Object.isNull(read) || !GitHubApi.read(() => read.readNullableObject(Resources.permissionsField)?.readBoolean(Resources.pushField) ?? false))
      return new Set();
    const writers: readonly (string | null)[] = await Promise.all(logins.map(login => this.turns.takeAsync(false, signal, async () => {
      const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(Resources.formatPermissionPath(login)), token, signal);
      return !Object.isNull(answer) && GitHubApi.read(() => Resources.writingPermissions.includes(answer.readString(Resources.permissionField))) ? login : null;
    })));
    return new Set(writers.filter(t => !Object.isNull(t)));
  }

  private async listAsync(repository: GitHubRepository, path: string, token: string, signal: AbortSignal): Promise<readonly JsonReader[] | null> {
    const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.pathOf(path), token, signal);
    return Object.isNull(answer) ? null : GitHubApi.read(() => answer.readObjectArray(Resources.itemsField));
  }

  private static openedOf(item: JsonReader): FoundEvent {
    const number: number = item.readInteger(Resources.numberField);
    const opener: string | null = GitHubRepositoryEvents.loginOf(item);
    const isPullRequest: boolean = item.hasField(Resources.pullRequestField);
    return new FoundEvent(isPullRequest ? RepositoryEventKind.PullRequestOpened : RepositoryEventKind.IssueOpened, Resources.formatItemEventId(number), number,
      isPullRequest, Date.parse(item.readString(Resources.createdAtField)), opener, opener);
  }

  private static commentOf(path: string, comment: JsonReader, openers: ReadonlyMap<number, string | null>): readonly FoundEvent[] {
    const url: string = comment.readString(Resources.htmlUrlField);
    const number: number = Number(Resources.itemUrlPattern.exec(url)?.[1] ?? 0);
    return number === 0 ? [] : [new FoundEvent(RepositoryEventKind.Commented, Resources.formatCommentEventId(path, comment.readInteger(Resources.idField)), number,
      Resources.pullUrlPattern.test(url), Date.parse(comment.readString(Resources.createdAtField)), GitHubRepositoryEvents.loginOf(comment),
      openers.get(number) ?? null)];
  }

  private static loginOf(item: JsonReader): string | null {
    return item.readNullableObject(Resources.userField)?.readNonBlankString(Resources.loginField) ?? null;
  }
}
