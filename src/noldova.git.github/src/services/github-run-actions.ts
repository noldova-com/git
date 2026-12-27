/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { RunAction, RunActionAnswer, RunActionOutcome, type RunActionRequest } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { RunAnswer } from "../models/run-answer.ts";
import type { SentAnswer } from "../models/sent-answer.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";
import { GitHubChange } from "./github-change.ts";

export class GitHubRunActions {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;
  private readonly change: GitHubChange;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
    this.change = new GitHubChange(api);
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
    const answer: SentAnswer = await this.change.sendAsync(repository, GitHubRunActions.pathOf(request), token, signal);
    if (!answer.isAnswered)
      return new RunActionAnswer(RunActionOutcome.Unanswered);
    return answer.isAccepted ? new RunActionAnswer(RunActionOutcome.Accepted) : new RunActionAnswer(RunActionOutcome.Refused, answer.reason);
  }

  private static pathOf(request: RunActionRequest): string {
    const run: string = encodeURIComponent(request.run.id);
    if (!Object.isNull(request.job))
      return Resources.formatJobRerunPath(encodeURIComponent(request.job));
    if (request.action === RunAction.Cancel)
      return Resources.formatRunCancelPath(run);
    return request.action === RunAction.RerunFailedJobs ? Resources.formatFailedJobsRerunPath(run) : Resources.formatRunRerunPath(run);
  }
}
