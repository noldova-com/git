/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import { HostStepLog, StepLogOutcome, type StepLogQuery } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { StepLogText } from "../models/step-log-text.ts";
import { Resources } from "../resources.ts";
import type { Fetcher } from "../types/fetcher.ts";
import { AnswerText } from "./answer-text.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubStepLogs {
  private readonly fetcher: Fetcher;
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;

  public constructor(fetcher: Fetcher, api: GitHubApi, tokens: IGitHubTokens) {
    this.fetcher = fetcher;
    this.api = api;
    this.tokens = tokens;
  }

  public async readAsync(query: StepLogQuery, signal: AbortSignal): Promise<HostStepLog | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(query.run);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    if (repository.host !== Resources.host)
      return new HostStepLog(StepLogOutcome.Elsewhere);
    const address: string | null = await this.readAddressAsync(repository, query, token, signal);
    const log: HostStepLog = Object.isNull(address) ? new HostStepLog(StepLogOutcome.Missing) : await this.readLogAsync(address, signal);
    return this.tokens.holds(token) ? log : null;
  }

  private async readAddressAsync(repository: GitHubRepository, query: StepLogQuery, token: string, signal: AbortSignal): Promise<string | null> {
    try {
      return await this.api.redirectOfAsync(repository.host, repository.pathOf(Resources.formatStepLogPath(query.job, query.step)), token, signal);
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async readLogAsync(address: string, signal: AbortSignal): Promise<HostStepLog> {
    const url: URL | null = GitHubStepLogs.logUrlOf(address);
    if (Object.isNull(url))
      return new HostStepLog(StepLogOutcome.Elsewhere);
    try {
      const log: HostStepLog = await this.fetchLogAsync(url, AbortSignal.any([signal, AbortSignal.timeout(Resources.requestTimeout)]));
      signal.throwIfAborted();
      return log;
    }
    catch (error) {
      throw GitHubApi.unreachable(error, signal);
    }
  }

  private async fetchLogAsync(url: URL, within: AbortSignal): Promise<HostStepLog> {
    const response: Response = await this.askAsync(url, {}, within);
    if (response.ok) {
      const length: number = GitHubStepLogs.lengthOf(response);
      if (length > Resources.maximumLogBytes) {
        await response.body?.cancel();
        return await this.fetchEndAsync(url, length, within);
      }
      const raw: string | null = await AnswerText.readAsync(response, Resources.maximumLogBytes);
      return Object.isNull(raw) ? new HostStepLog(StepLogOutcome.TooLarge) : StepLogText.of(raw);
    }
    await response.body?.cancel();
    if (Resources.redirectStatuses.includes(response.status))
      return new HostStepLog(StepLogOutcome.Elsewhere);
    if (Resources.missingLogStatuses.includes(response.status))
      return new HostStepLog(StepLogOutcome.Missing);
    throw GitHubApi.failure(FailureCode.Unavailable, Resources.formatRefusedRequest(response.status));
  }

  private async fetchEndAsync(url: URL, length: number, within: AbortSignal): Promise<HostStepLog> {
    const first: number = length - Resources.maximumLogBytes;
    const last: number = length - 1;
    const response: Response = await this.askAsync(url, { [Resources.rangeHeader]: Resources.formatRange(first, last) }, within);
    const isPart: boolean = response.status === Resources.partStatus && !response.headers.has(Resources.contentEncodingHeader)
      && response.headers.get(Resources.contentRangeHeader) === Resources.formatContentRange(first, last, length);
    if (!isPart)
      await response.body?.cancel();
    const raw: string | null = isPart ? await AnswerText.readAsync(response, Resources.maximumLogBytes) : null;
    return Object.isNull(raw) ? new HostStepLog(StepLogOutcome.TooLarge) : StepLogText.of(GitHubStepLogs.wholeLinesOf(raw), StepLogOutcome.End);
  }

  private askAsync(url: URL, headers: Readonly<Record<string, string>>, within: AbortSignal): Promise<Response> {
    return this.fetcher(url.href, {
      headers: { [Resources.userAgentHeader]: Resources.userAgent, ...headers },
      redirect: Resources.manualRedirect,
      signal: within
    });
  }

  private static lengthOf(response: Response): number {
    const length: string = response.headers.get(Resources.contentLengthHeader) ?? "";
    return response.headers.has(Resources.contentEncodingHeader) || !Resources.contentLengthPattern.test(length) ? 0 : Number(length);
  }

  private static wholeLinesOf(raw: string): string {
    const next: number = raw.indexOf(Resources.logLineSeparator) + 1;
    return next === raw.length ? raw : raw.slice(next);
  }

  private static logUrlOf(address: string): URL | null {
    const url: URL | null = URL.parse(address);
    return !Object.isNull(url) && url.protocol === Resources.httpsProtocol && url.port.length === 0 && url.username.length === 0 && url.password.length === 0
      && Resources.logHostPattern.test(url.hostname) ? url : null;
  }
}
