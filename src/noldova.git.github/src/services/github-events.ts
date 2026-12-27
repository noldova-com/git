/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException, JsonReader } from "@noldova/context.json";

import { EventsRefusal } from "../enums/events-refusal.ts";
import { EventsRefusedException } from "../exceptions/events-refused.exception.ts";
import { CreatedSubscription } from "../models/created-subscription.ts";
import { EventSubscription } from "../models/event-subscription.ts";
import { EventSubscriptionList } from "../models/event-subscription-list.ts";
import { Resources } from "../resources.ts";
import type { Fetcher } from "../types/fetcher.ts";
import { AnswerText } from "./answer-text.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubEvents {
  private readonly fetcher: Fetcher;

  public constructor(fetcher: Fetcher) {
    this.fetcher = fetcher;
  }

  public async listAsync(token: string, signal: AbortSignal): Promise<EventSubscriptionList> {
    return this.readAsync(Resources.eventSubscriptionsPageUrl, { headers: GitHubApi.headersOf(token) }, signal, t => EventSubscriptionList.fromJson(t));
  }

  public async createAsync(token: string, address: string, signal: AbortSignal): Promise<CreatedSubscription> {
    return this.readAsync(Resources.eventSubscriptionsUrl, {
      method: Resources.postMethod,
      headers: { ...GitHubApi.headersOf(token), [Resources.contentTypeHeader]: Resources.jsonType },
      body: JSON.stringify({ [Resources.resourceUrlField]: address, [Resources.eventTypesField]: Resources.pullRequestEventTypes })
    }, signal, (t, status) => new CreatedSubscription(EventSubscription.fromJson(t), status === Resources.createdStatus));
  }

  public async deleteAsync(token: string, id: string): Promise<void> {
    const response: Response = await this.askAsync(Resources.formatEventSubscriptionUrl(id),
      { method: Resources.deleteMethod, headers: GitHubApi.headersOf(token) }, AbortSignal.timeout(Resources.requestTimeout));
    await response.body?.cancel();
  }

  public async openAsync(token: string, id: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const response: Response = await this.askAsync(Resources.formatEventStreamUrl(id),
      { headers: { ...GitHubApi.headersOf(token), [Resources.acceptHeader]: Resources.eventStreamType } }, signal);
    const type: string = response.headers.get(Resources.contentTypeHeader) ?? "";
    if (Object.isNull(response.body) || !type.toLowerCase().startsWith(Resources.eventStreamType)) {
      await response.body?.cancel();
      throw new EventsRefusedException(EventsRefusal.Unavailable);
    }
    return response.body;
  }

  private async readAsync<T>(url: string, init: RequestInit, signal: AbortSignal, read: (reader: JsonReader, status: number) => T): Promise<T> {
    const limited: AbortSignal = AbortSignal.any([signal, AbortSignal.timeout(Resources.requestTimeout)]);
    const response: Response = await this.askAsync(url, init, limited);
    try {
      const text: string | null = await AnswerText.readAsync(response, Resources.maximumAnswerBytes);
      return read(JsonReader.parse(text ?? ""), response.status);
    }
    catch (error) {
      signal.throwIfAborted();
      if (error instanceof TypeError || error instanceof SyntaxError || error instanceof JsonException || limited.aborted)
        throw new EventsRefusedException(EventsRefusal.Unavailable);
      throw error;
    }
  }

  private async askAsync(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, { ...init, redirect: Resources.manualRedirect, signal });
    }
    catch (error) {
      if (error instanceof TypeError || error instanceof DOMException && error.name === Resources.timeoutErrorName)
        throw new EventsRefusedException(EventsRefusal.Unavailable);
      throw error;
    }
    if (response.ok)
      return response;
    throw GitHubEvents.refusalOf(response, await GitHubEvents.reasonOfAsync(response));
  }

  private static async reasonOfAsync(response: Response): Promise<string> {
    const status: string = Resources.formatRefusalStatus(response.status);
    try {
      const text: string | null = await AnswerText.readAsync(response, Resources.maximumRefusalBytes);
      const message: string = JsonReader.parse(text ?? "").readNonBlankString(Resources.messageField);
      const shown: string = message.replaceAll(Resources.controlCharacterPattern, " ").replaceAll(Resources.nameInReasonPattern, Resources.leftOutOfReason);
      return `${status}, ${shown.trim().slice(0, Resources.maximumReasonLength)}`;
    }
    catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError || error instanceof JsonException
        || error instanceof DOMException && error.name === Resources.timeoutErrorName)
        return status;
      throw error;
    }
  }

  private static refusalOf(response: Response, reason: string): EventsRefusedException {
    if (response.status === Resources.unauthorizedStatus)
      return new EventsRefusedException(EventsRefusal.SignedOut, null, reason);
    if (response.status === Resources.notFoundStatus)
      return new EventsRefusedException(EventsRefusal.Missing, Resources.eventsMissingWait, reason);
    if (response.status === Resources.unprocessableStatus)
      return new EventsRefusedException(EventsRefusal.Full, Resources.eventsFullWait, reason);
    const isLimited: boolean = GitHubApi.isRateLimited(response) || response.status === Resources.forbiddenStatus && Resources.rateLimitedPattern.test(reason);
    if (response.status === Resources.forbiddenStatus && !isLimited)
      return new EventsRefusedException(EventsRefusal.NotEnabled, Resources.eventsNotEnabledWait, reason);
    const until: number | null = isLimited ? GitHubApi.limitedUntilOf(response) ?? Date.now() + Resources.rateLimitedWait : GitHubApi.retryAtOf(response);
    return new EventsRefusedException(EventsRefusal.Unavailable, Object.isNull(until) ? null : Math.max(0, until - Date.now()), reason);
  }
}
