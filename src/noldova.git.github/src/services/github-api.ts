/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException, type JsonObject, JsonReader } from "@noldova/context.json";
import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostingProtocolException } from "@noldova/git.hosting.protocol";

import { GitHubRateLimitedException } from "../exceptions/github-rate-limited.exception.ts";
import { GitHubUnreachableException } from "../exceptions/github-unreachable.exception.ts";
import { CachedAnswer } from "../models/cached-answer.ts";
import { GraphAnswer } from "../models/graph-answer.ts";
import { RateLimitWindow } from "../models/rate-limit-window.ts";
import { Resources } from "../resources.ts";
import type { Fetcher } from "../types/fetcher.ts";
import type { MayAsk } from "../types/may-ask.ts";
import { AnswerText } from "./answer-text.ts";
import { PartReader } from "./part-reader.ts";

export class GitHubApi {
  private readonly fetcher: Fetcher;
  private readonly answers: Map<string, Map<string, CachedAnswer>> = new Map();
  private readonly limits: Map<string, RateLimitWindow> = new Map();
  private readonly graphLimits: Map<string, RateLimitWindow> = new Map();
  private readonly refusals: Map<string, number> = new Map();
  private readonly sharedRefusals: Map<string, number> = new Map();
  private readonly outdated: Map<string, number> = new Map();

  public constructor(fetcher: Fetcher) {
    this.fetcher = fetcher;
  }

  public async getAsync(host: string, path: string, token: string, signal: AbortSignal, isFresh: boolean = false,
    mayAsk?: MayAsk): Promise<JsonReader | null> {
    const url: string = Resources.formatApiUrl(host) + path;
    const cached: CachedAnswer | undefined = this.answersOf(token).get(url);
    const now: number = Date.now();
    const isNearLimit: boolean = this.limits.get(token)?.isNearAt(now, Resources.nearLimitFloor) ?? false;
    if (!Object.isUndefined(cached) && (isNearLimit || !isFresh && now - cached.readAt < Resources.freshFor && cached.readAt > this.outdatedAt(url)))
      return this.reuse(url, cached, cached.readAt, token);
    const isSearch: boolean = path.startsWith(Resources.searchPath);
    return await this.unlessRefusedAsync(token, isSearch ? null : this.refusals, () => this.readAsync(url, token, cached, now, signal, isSearch, mayAsk));
  }

  public confirmAsync(host: string, path: string, token: string, signal: AbortSignal, mayAsk: MayAsk): Promise<JsonReader | null> {
    const url: string = Resources.formatApiUrl(host) + path;
    const cached: CachedAnswer | undefined = this.answersOf(token).get(url);
    return this.unlessRefusedAsync(token, this.refusals, () => this.readAsync(url, token, cached, Date.now(), signal, false, mayAsk));
  }

  public lowUntil(token: string): number | null {
    const limit: RateLimitWindow | undefined = this.limits.get(token);
    return limit?.isNearAt(Date.now(), Resources.nearLimitFloor) ? limit.resetAt : null;
  }

  public getNowAsync(host: string, path: string, token: string, signal: AbortSignal): Promise<JsonReader | null> {
    return this.readAsync(Resources.formatApiUrl(host) + path, token, undefined, Date.now(), signal);
  }

  public async sendAsync(host: string, path: string, token: string, signal: AbortSignal, method: string = Resources.postMethod,
    body: JsonObject | null = null): Promise<Response> {
    const headers: Record<string, string> = GitHubApi.headersOf(token);
    const response: Response = await this.fetchAsync(Resources.formatApiUrl(host) + path, Object.isNull(body) ? { method, headers }
      : { method, headers: { ...headers, [Resources.contentTypeHeader]: Resources.jsonType }, body: JSON.stringify(body) }, signal);
    GitHubApi.noteLimit(this.limits, token, response);
    const isMoved: boolean = Resources.redirectStatuses.includes(response.status);
    if (!isMoved && !GitHubApi.isRateLimited(response))
      return response;
    await GitHubApi.dropBodyAsync(response);
    throw isMoved ? GitHubApi.failure(FailureCode.Unavailable, Resources.movedMessage) : GitHubApi.rateLimited(response);
  }

  public async postAsync(host: string, path: string, token: string, body: Readonly<Record<string, string | boolean>>, signal: AbortSignal): Promise<JsonReader> {
    const response: Response = await this.fetchAsync(Resources.formatApiUrl(host) + path, {
      method: Resources.postMethod,
      headers: { ...GitHubApi.headersOf(token), [Resources.contentTypeHeader]: Resources.jsonType },
      body: JSON.stringify(body)
    }, signal);
    if (response.status === Resources.notFoundStatus) {
      await GitHubApi.dropBodyAsync(response);
      throw GitHubApi.failure(FailureCode.NotFound, Resources.notFoundMessage);
    }
    if (response.status === Resources.unprocessableStatus) {
      await GitHubApi.dropBodyAsync(response);
      throw GitHubApi.failure(FailureCode.Conflict, Resources.refusedPullRequestMessage);
    }
    return GitHubApi.readerOf(await GitHubApi.bodyOf(response, signal));
  }

  public async redirectOfAsync(host: string, path: string, token: string, signal: AbortSignal): Promise<string | null> {
    let url: string = Resources.formatApiUrl(host) + path;
    for (let hop: number = 0; hop <= Resources.apiRedirects; hop++) {
      const response: Response = await this.fetchAsync(url, { headers: GitHubApi.headersOf(token) }, signal);
      GitHubApi.noteLimit(this.limits, token, response);
      await GitHubApi.dropBodyAsync(response);
      if (Resources.missingLogStatuses.includes(response.status))
        return null;
      const address: string | null = response.headers.get(Resources.locationHeader);
      if (!Resources.redirectStatuses.includes(response.status) || Object.isNull(address))
        throw GitHubApi.refusalOf(response) ?? GitHubApi.failure(FailureCode.Unavailable, Resources.unreadableAnswerMessage);
      const next: URL | null = GitHubApi.apiUrlOf(address, url);
      if (Object.isNull(next))
        return address;
      url = next.href;
    }
    throw GitHubApi.failure(FailureCode.Unavailable, Resources.movedMessage);
  }

  public outdate(host: string, path: string): void {
    this.outdated.set((Resources.formatApiUrl(host) + path).toLowerCase(), Date.now());
  }

  public isOutdatedSince(host: string, path: string, at: number): boolean {
    return this.outdatedAt(Resources.formatApiUrl(host) + path) >= at;
  }

  public isGraphNearLimit(token: string): boolean {
    return this.graphLimits.get(token)?.isNearAt(Date.now(), Resources.nearLimitFloor) ?? false;
  }

  public queryAsync(token: string, query: string, variables: JsonObject, signal: AbortSignal, host: string = Resources.host): Promise<JsonReader> {
    return this.unlessRefusedAsync(token, null, () => this.askGraphAsync(token, query, variables, signal, host));
  }

  public keepOnly(isHeld: (token: string) => boolean): void {
    for (const token of [...this.answers.keys()]) {
      if (!isHeld(token))
        this.answers.delete(token);
    }
    for (const limits of [this.limits, this.graphLimits, this.refusals, this.sharedRefusals]) {
      for (const token of [...limits.keys()]) {
        if (!isHeld(token))
          limits.delete(token);
      }
    }
  }

  public static isAnswered(error: unknown): boolean {
    return error instanceof MethodFailureException && !(error instanceof GitHubUnreachableException);
  }

  public static isUnauthorized(error: unknown): boolean {
    return error instanceof MethodFailureException && error.failure.code === FailureCode.Unauthorized;
  }

  public static failure(code: FailureCode, message: string): MethodFailureException {
    return new MethodFailureException(new Failure(code, message));
  }

  public static read<T>(read: () => T): T {
    try {
      return read();
    }
    catch (error) {
      if (error instanceof SyntaxError || error instanceof JsonException || error instanceof HostingProtocolException) {
        const field: string | null = PartReader.fieldOf(error);
        throw GitHubApi.failure(FailureCode.Unavailable, Object.isNull(field) ? Resources.unreadableAnswerMessage : Resources.formatUnreadableAnswer(field));
      }
      throw error;
    }
  }

  private async unlessRefusedAsync<T>(token: string, own: Map<string, number> | null, askAsync: () => Promise<T>): Promise<T> {
    const sharedUntil: number = this.sharedRefusals.get(token) ?? 0;
    const until: number = Math.max(sharedUntil, own?.get(token) ?? 0);
    if (Date.now() < until)
      throw new GitHubRateLimitedException(until, until === sharedUntil);
    try {
      return await askAsync();
    }
    catch (error) {
      if (error instanceof GitHubRateLimitedException)
        (error.isShared ? this.sharedRefusals : own)?.set(token, error.until);
      throw error;
    }
  }

  private answersOf(token: string): Map<string, CachedAnswer> {
    let answers: Map<string, CachedAnswer> | undefined = this.answers.get(token);
    if (Object.isUndefined(answers)) {
      answers = new Map();
      this.answers.set(token, answers);
    }
    return answers;
  }

  private async askGraphAsync(token: string, query: string, variables: JsonObject, signal: AbortSignal, host: string): Promise<JsonReader> {
    const response: Response = await this.fetchAsync(Resources.formatGraphUrl(host), {
      method: Resources.postMethod,
      headers: { ...GitHubApi.headersOf(token), [Resources.contentTypeHeader]: Resources.jsonType },
      body: JSON.stringify({ query, variables })
    }, signal);
    GitHubApi.noteLimit(this.graphLimits, token, response);
    const retryAt: number | null = GitHubApi.retryAtOf(response);
    const resetAt: number | null = GitHubApi.resetAtOf(response);
    const isLimitSpent: boolean = response.headers.get(Resources.rateLimitRemainingHeader) === Resources.noneRemaining;
    const answer: JsonReader = GitHubApi.readerOf(await GitHubApi.bodyOf(response, signal));
    if (GitHubApi.read(() => GraphAnswer.isSecondaryLimited(answer)))
      throw new GitHubRateLimitedException(retryAt, true);
    if (GitHubApi.read(() => GraphAnswer.isRateLimited(answer, isLimitSpent)))
      throw new GitHubRateLimitedException(retryAt ?? resetAt, false);
    return answer;
  }

  private async readAsync(url: string, token: string, cached: CachedAnswer | undefined, now: number, signal: AbortSignal,
    isSearch: boolean = false, mayAsk?: MayAsk): Promise<JsonReader | null> {
    const headers: Record<string, string> = GitHubApi.headersOf(token);
    const tag: string | null = cached?.tag ?? null;
    if (!Object.isNull(tag))
      headers[Resources.ifNoneMatchHeader] = tag;
    const response: Response | null = await this.followAsync(url, token, { headers }, signal, isSearch, mayAsk);
    if (Object.isNull(response))
      return null;
    if (response.status === Resources.notModifiedStatus && !Object.isUndefined(cached))
      return this.reuse(url, cached, now, token);
    if (response.status === Resources.notFoundStatus) {
      await GitHubApi.dropBodyAsync(response);
      return null;
    }
    const body: string = await GitHubApi.bodyOf(response, signal);
    const reader: JsonReader = GitHubApi.readerOf(body);
    this.keep(url, new CachedAnswer(response.headers.get(Resources.tagHeader), body, now), token);
    return reader;
  }

  private outdatedAt(url: string): number {
    const address: string = url.toLowerCase();
    let latest: number = 0;
    for (const [prefix, at] of this.outdated) {
      if (address === prefix || address.startsWith(prefix + Resources.repositoryPathSeparator))
        latest = Math.max(latest, at);
    }
    return latest;
  }

  private static noteLimit(limits: Map<string, RateLimitWindow>, token: string, response: Response): void {
    const remaining: number = Number(response.headers.get(Resources.rateLimitRemainingHeader) ?? "");
    const reset: number = Number(response.headers.get(Resources.rateLimitResetHeader) ?? "");
    if (!Number.isSafeInteger(remaining) || remaining < 0 || !Number.isSafeInteger(reset) || reset <= 0)
      return;
    const window: RateLimitWindow = new RateLimitWindow(remaining, reset * Resources.millisecondsPerSecond);
    if (window.replaces(limits.get(token)))
      limits.set(token, window);
  }

  private reuse(url: string, cached: CachedAnswer, readAt: number, token: string): JsonReader {
    this.keep(url, cached.readAgainAt(readAt), token);
    return GitHubApi.readerOf(cached.body);
  }

  private keep(url: string, answer: CachedAnswer, token: string): void {
    const answers: Map<string, CachedAnswer> | undefined = this.answers.get(token);
    if (Object.isUndefined(answers))
      return;
    answers.delete(url);
    if (answer.body.length > Resources.maximumKeptLength)
      return;
    answers.set(url, answer);
    for (const oldest of answers.keys()) {
      if (answers.size <= Resources.keptAnswers)
        break;
      answers.delete(oldest);
    }
  }

  private async fetchAsync(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, { ...init, redirect: Resources.manualRedirect, signal: AbortSignal.any([signal, AbortSignal.timeout(Resources.requestTimeout)]) });
    }
    catch (error) {
      throw GitHubApi.unreachable(error, signal);
    }
    signal.throwIfAborted();
    if (response.status === Resources.unauthorizedStatus) {
      await GitHubApi.dropBodyAsync(response);
      throw GitHubApi.failure(FailureCode.Unauthorized, Resources.signedOutMessage);
    }
    return response;
  }

  private async followAsync(first: string, token: string, init: RequestInit, signal: AbortSignal, isSearch: boolean,
    mayAsk?: MayAsk): Promise<Response | null> {
    let url: string = first;
    for (let hop: number = 0; hop <= Resources.apiRedirects; hop++) {
      if (!(mayAsk?.(token) ?? true))
        return null;
      const response: Response = await this.fetchAsync(url, init, signal);
      if (!isSearch)
        GitHubApi.noteLimit(this.limits, token, response);
      if (!Resources.redirectStatuses.includes(response.status))
        return response;
      await GitHubApi.dropBodyAsync(response);
      const next: URL | null = GitHubApi.apiUrlOf(response.headers.get(Resources.locationHeader), url);
      if (Object.isNull(next))
        break;
      url = next.href;
    }
    throw GitHubApi.failure(FailureCode.Unavailable, Resources.movedMessage);
  }

  private static apiUrlOf(address: string | null, base: string): URL | null {
    const url: URL | null = Object.isNull(address) ? null : URL.parse(address, base);
    return !Object.isNull(url) && url.origin === new URL(base).origin && url.username.length === 0 && url.password.length === 0 ? url : null;
  }

  public static headersOf(token: string): Record<string, string> {
    return {
      [Resources.acceptHeader]: Resources.gitHubJsonType, [Resources.authorizationHeader]: Resources.formatBearer(token), [Resources.userAgentHeader]: Resources.userAgent,
      [Resources.apiVersionHeader]: Resources.apiVersion
    };
  }

  private static async bodyOf(response: Response, signal: AbortSignal): Promise<string> {
    if (response.status === Resources.forbiddenStatus && !GitHubApi.isRateLimited(response))
      throw await GitHubApi.forbiddenAsync(response, signal);
    const refusal: MethodFailureException | null = GitHubApi.refusalOf(response);
    if (!Object.isNull(refusal)) {
      await GitHubApi.dropBodyAsync(response);
      throw refusal;
    }
    const body: string | null = await GitHubApi.textOf(response, Resources.maximumAnswerBytes, signal);
    if (Object.isNull(body))
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.answerTooLargeMessage);
    return body;
  }

  private static async forbiddenAsync(response: Response, signal: AbortSignal): Promise<MethodFailureException> {
    const reason: string = await GitHubApi.textOf(response, Resources.maximumRefusalBytes, signal) ?? "";
    return Resources.rateLimitedPattern.test(reason) ? new GitHubRateLimitedException(null, true)
      : GitHubApi.failure(FailureCode.Unavailable, Resources.formatRefusedRequest(response.status));
  }

  private static async textOf(response: Response, limit: number, signal: AbortSignal): Promise<string | null> {
    let text: string | null;
    try {
      text = await AnswerText.readAsync(response, limit);
    }
    catch (error) {
      throw GitHubApi.unreachable(error, signal);
    }
    signal.throwIfAborted();
    return text;
  }

  private static refusalOf(response: Response): MethodFailureException | null {
    if (GitHubApi.isRateLimited(response))
      return GitHubApi.rateLimited(response);
    if (Resources.redirectStatuses.includes(response.status))
      return GitHubApi.failure(FailureCode.Unavailable, Resources.movedMessage);
    return response.ok ? null : GitHubApi.failure(FailureCode.Unavailable, Resources.formatRefusedRequest(response.status));
  }

  private static async dropBodyAsync(response: Response): Promise<void> {
    await response.body?.cancel();
  }

  public static unreachable(error: unknown, signal: AbortSignal): unknown {
    if (signal.aborted)
      return signal.reason;
    if (error instanceof DOMException && error.name === Resources.timeoutErrorName)
      return new GitHubUnreachableException(FailureCode.DeadlineExceeded);
    if (error instanceof TypeError)
      return new GitHubUnreachableException(FailureCode.Unavailable);
    return error;
  }

  public static isRateLimited(response: Response): boolean {
    return response.status === Resources.tooManyRequestsStatus
      || response.status === Resources.forbiddenStatus && (response.headers.get(Resources.rateLimitRemainingHeader) === Resources.noneRemaining
        || response.headers.has(Resources.retryAfterHeader));
  }

  public static retryAtOf(response: Response): number | null {
    const after: number = Number(response.headers.get(Resources.retryAfterHeader) ?? "");
    return Number.isSafeInteger(after) && after > 0 ? Date.now() + after * Resources.millisecondsPerSecond : null;
  }

  public static limitedUntilOf(response: Response): number | null {
    const isSpent: boolean = (response.headers.get(Resources.rateLimitRemainingHeader) ?? Resources.noneRemaining) === Resources.noneRemaining;
    return GitHubApi.retryAtOf(response) ?? (isSpent ? GitHubApi.resetAtOf(response) : null);
  }

  private static resetAtOf(response: Response): number | null {
    const reset: number = Number(response.headers.get(Resources.rateLimitResetHeader) ?? "");
    return Number.isSafeInteger(reset) && reset > 0 ? reset * Resources.millisecondsPerSecond : null;
  }

  private static rateLimited(response: Response): GitHubRateLimitedException {
    return new GitHubRateLimitedException(GitHubApi.limitedUntilOf(response), response.headers.get(Resources.rateLimitRemainingHeader) !== Resources.noneRemaining);
  }

  private static readerOf(body: string): JsonReader {
    return GitHubApi.read(() => {
      const value: unknown = JSON.parse(body);
      return JsonReader.fromValue(Array.isArray(value) ? { [Resources.itemsField]: value } : value);
    });
  }
}
