/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import { RunAction, RunActionAnswer, RunActionOutcome, type RunActionRequest } from "@noldova/git.hosting.protocol";

import { GitHubUnreachableException } from "../exceptions/github-unreachable.exception.ts";
import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { RunAnswer } from "../models/run-answer.ts";
import { Resources } from "../resources.ts";
import { AnswerText } from "./answer-text.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubRunActions {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
  }

  public async sendAsync(request: RunActionRequest, signal: AbortSignal): Promise<RunActionAnswer | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(request.run);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    try {
      const isAsShown: boolean | null = await this.isAsShownAsync(repository, request, token, signal);
      if (Object.isNull(isAsShown) || !this.tokens.holds(token))
        return null;
      return isAsShown ? await this.postAsync(repository, request, token, signal) : new RunActionAnswer(RunActionOutcome.Changed);
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async isAsShownAsync(repository: GitHubRepository, request: RunActionRequest, token: string, signal: AbortSignal): Promise<boolean | null> {
    const jobPath: string | null = Object.isNull(request.job) ? null : repository.pathOf(Resources.formatJobPath(encodeURIComponent(request.job)));
    const [run, job] = await Promise.all([
      this.api.getNowAsync(repository.host, repository.pathOf(Resources.formatRunPath(encodeURIComponent(request.run.id))), token, signal),
      Object.isNull(jobPath) ? Promise.resolve(null) : this.api.getNowAsync(repository.host, jobPath, token, signal)]);
    if (Object.isNull(run))
      return null;
    return GitHubApi.read(() => run.readInteger(Resources.runAttemptField) === request.attempt
      && RunAnswer.isEnded(run) === (request.action !== RunAction.Cancel)
      && (Object.isNull(jobPath) || !Object.isNull(job) && job.readInteger(Resources.runIdField) === run.readInteger(Resources.idField)
        && job.readInteger(Resources.runAttemptField) === request.attempt));
  }

  private async postAsync(repository: GitHubRepository, request: RunActionRequest, token: string, signal: AbortSignal): Promise<RunActionAnswer> {
    try {
      const response: Response = await this.api.sendAsync(repository.host, repository.pathOf(GitHubRunActions.pathOf(request)), token, signal);
      if (!response.ok && response.status < Resources.firstServerErrorStatus)
        return new RunActionAnswer(RunActionOutcome.Refused, await GitHubRunActions.reasonOf(response, signal));
      await response.body?.cancel();
      return new RunActionAnswer(response.ok ? RunActionOutcome.Accepted : RunActionOutcome.Unanswered);
    }
    catch (error) {
      if (!(error instanceof GitHubUnreachableException))
        throw error;
      return new RunActionAnswer(RunActionOutcome.Unanswered);
    }
    finally {
      this.api.outdate(repository.host, repository.path);
    }
  }

  private static pathOf(request: RunActionRequest): string {
    const run: string = encodeURIComponent(request.run.id);
    if (!Object.isNull(request.job))
      return Resources.formatJobRerunPath(encodeURIComponent(request.job));
    if (request.action === RunAction.Cancel)
      return Resources.formatRunCancelPath(run);
    return request.action === RunAction.RerunFailedJobs ? Resources.formatFailedJobsRerunPath(run) : Resources.formatRunRerunPath(run);
  }

  private static async reasonOf(response: Response, signal: AbortSignal): Promise<string | null> {
    if (response.status === Resources.notFoundStatus) {
      await response.body?.cancel();
      return null;
    }
    let reason: string;
    try {
      const body: string | null = await AnswerText.readAsync(response, Resources.maximumRefusalBytes);
      if (Object.isNull(body))
        return null;
      reason = JsonReader.parse(body).readString(Resources.messageField);
    }
    catch {
      signal.throwIfAborted();
      return null;
    }
    const plain: string = reason.replaceAll(Resources.controlCharacterPattern, " ").trim().slice(0, Resources.maximumReasonLength);
    return plain.length === 0 ? null : plain;
  }
}
