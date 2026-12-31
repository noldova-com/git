/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject, JsonReader } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { type HostReference, PullRequestAction, PullRequestActionAnswer, PullRequestActionOutcome, type PullRequestActionRequest,
  type PullRequestActions } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { PullRequestStanding } from "../models/pull-request-standing.ts";
import { RepositoryAnswer } from "../models/repository-answer.ts";
import type { SentAnswer } from "../models/sent-answer.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";
import { GitHubChange } from "./github-change.ts";

export class GitHubPullRequestActions {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;
  private readonly change: GitHubChange;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
    this.change = new GitHubChange(api);
  }

  public readAsync(reference: HostReference, signal: AbortSignal): Promise<PullRequestActions | null> {
    return this.runAsync(reference, signal, (_repository, _token, actions) => Promise.resolve(actions));
  }

  public sendAsync(request: PullRequestActionRequest, signal: AbortSignal): Promise<PullRequestActionAnswer | null> {
    return this.runAsync(request.pullRequest, signal, async (repository, token, actions) => {
      const hindrance: PullRequestActionOutcome | null = GitHubPullRequestActions.hindranceOf(request, actions);
      if (!Object.isNull(hindrance))
        return new PullRequestActionAnswer(hindrance);
      // The person can choose another account while the pull request is read, which leaves this one signed in. The choice is only compared, never sent with.
      const chosen: string | null = Object.isNull(request.accountId) ? token : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
      if (!this.tokens.holds(token))
        return null;
      return chosen === token ? await this.postAsync(repository, request, token, signal) : new PullRequestActionAnswer(PullRequestActionOutcome.Changed);
    });
  }

  private async runAsync<T>(reference: HostReference, signal: AbortSignal,
    run: (repository: GitHubRepository, token: string, actions: PullRequestActions) => Promise<T | null>): Promise<T | null> {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    try {
      const actions: PullRequestActions | null = await this.readActionsAsync(repository, reference.number, token, signal);
      return Object.isNull(actions) || !this.tokens.holds(token) ? null : await run(repository, token, actions);
    }
    catch (error) {
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      throw error;
    }
  }

  private async readActionsAsync(repository: GitHubRepository, number: number, token: string, signal: AbortSignal): Promise<PullRequestActions | null> {
    let standing: PullRequestStanding | null = null;
    let checks: string | null = null;
    let threads: string | null = null;
    for (let page: number = 0; page < Resources.graphStandingPages; page++) {
      const answer: RepositoryAnswer | null = await this.askAsync(repository, token, Resources.formatStandingQuery(repository.isOnGitHub),
        { [Resources.numberField]: number, [Resources.graphChecksVariable]: checks, [Resources.graphThreadsVariable]: threads }, signal);
      if (Object.isNull(answer))
        return null;
      const read: PullRequestStanding = GitHubApi.read(() => new PullRequestStanding(answer, standing));
      standing = read;
      const moreChecks: string | null = GitHubApi.read(() => read.checksCursor);
      const moreThreads: string | null = GitHubApi.read(() => read.threadsCursor);
      if (Object.isNull(moreChecks) && Object.isNull(moreThreads)) {
        const isBehind: boolean | null = GitHubApi.read(() => read.mayHideBehind) && await this.isBehindAsync(repository, number, read.commitId, token, signal);
        const canBypass: boolean = await this.canBypassAsync(repository, GitHubApi.read(() => read.rulesetsToAsk), token, signal);
        return GitHubApi.read(() => read.actionsOf(isBehind, canBypass));
      }
      checks = moreChecks ?? checks;
      threads = moreThreads ?? threads;
    }
    throw GitHubApi.failure(FailureCode.Unavailable, Resources.answerTooLargeMessage);
  }

  private async canBypassAsync(repository: GitHubRepository, rulesets: readonly number[], token: string, signal: AbortSignal): Promise<boolean> {
    const answers: readonly boolean[] = await Promise.all(rulesets.map(async t => {
      try {
        const path: string = repository.pathOf(Resources.formatRulesetPath(t));
        const ruleset: JsonReader | null = await this.api.getAsync(repository.host, path, token, signal, true);
        return !Object.isNull(ruleset) && GitHubApi.read(() => ruleset.hasField(Resources.bypassField)
          && Resources.bypassValues.includes(ruleset.readNullableString(Resources.bypassField) ?? String.empty));
      }
      catch (error) {
        if (GitHubApi.isUnauthorized(error) || !GitHubApi.isAnswered(error))
          throw error;
        return false;
      }
    }));
    return answers.includes(true);
  }

  private async isBehindAsync(repository: GitHubRepository, number: number, commitId: string, token: string, signal: AbortSignal): Promise<boolean | null> {
    const answer: RepositoryAnswer | null = await this.askAsync(repository, token, Resources.graphBehindQuery,
      { [Resources.numberField]: number, [Resources.commitField]: commitId }, signal);
    return GitHubApi.read(() => {
      const compared: JsonReader | null = answer?.repository.readObject(Resources.graphPullRequestField).readNullableObject(Resources.graphBaseField)
        ?.readNullableObject(Resources.graphCompareField) ?? null;
      return Object.isNull(compared) ? null : compared.readInteger(Resources.graphBehindField) > 0;
    });
  }

  private async askAsync(repository: GitHubRepository, token: string, query: string, variables: JsonObject, signal: AbortSignal): Promise<RepositoryAnswer | null> {
    const answer: JsonReader = await this.api.queryAsync(token, query, { [Resources.ownerField]: repository.owner, [Resources.nameField]: repository.name, ...variables },
      signal, repository.host);
    return GitHubApi.read(() => {
      const data: JsonReader | null = answer.readNullableObject(Resources.dataField);
      const found: JsonReader | null = data?.readNullableObject(Resources.graphRepositoryField) ?? null;
      return Object.isNull(data) || Object.isNull(found?.readNullableObject(Resources.graphPullRequestField) ?? null) ? null
        : new RepositoryAnswer(data, repository.isOnGitHub && !answer.hasField(Resources.graphErrorsField));
    });
  }

  private async postAsync(repository: GitHubRepository, request: PullRequestActionRequest, token: string, signal: AbortSignal): Promise<PullRequestActionAnswer> {
    const isMerge: boolean = request.action === PullRequestAction.Merge;
    const answer: SentAnswer = await this.sendOnceAsync(repository, request, token, signal);
    if (!answer.isAnswered)
      return new PullRequestActionAnswer(PullRequestActionOutcome.Unanswered);
    if (answer.isAccepted)
      return new PullRequestActionAnswer(PullRequestActionOutcome.Accepted);
    return isMerge && answer.status === Resources.conflictStatus ? new PullRequestActionAnswer(PullRequestActionOutcome.Changed)
      : new PullRequestActionAnswer(PullRequestActionOutcome.Refused, answer.reason);
  }

  private sendOnceAsync(repository: GitHubRepository, request: PullRequestActionRequest, token: string, signal: AbortSignal): Promise<SentAnswer> {
    const { number } = request.pullRequest;
    if (request.action === PullRequestAction.Merge)
      return this.change.sendAsync(repository, Resources.formatPullMergePath(number), token, signal, Resources.putMethod,
        { [Resources.shaField]: request.commitId, [Resources.sentMethodField]: String(request.mergeMethod).toLowerCase() });
    if (request.action === PullRequestAction.Close)
      return this.change.sendAsync(repository, Resources.formatPullPath(number), token, signal, Resources.patchMethod, { [Resources.stateField]: Resources.closedPullState });
    return this.change.sendAsync(repository, Resources.formatPullReviewsPath(number), token, signal, Resources.postMethod, {
      [Resources.reviewCommitField]: request.commitId,
      ...Object.isNull(request.comment) ? { [Resources.reviewEventField]: Resources.approveEvent }
        : { [Resources.reviewEventField]: Resources.requestChangesEvent, [Resources.reviewBodyField]: request.comment }
    });
  }

  private static hindranceOf(request: PullRequestActionRequest, actions: PullRequestActions): PullRequestActionOutcome | null {
    if (request.commitId !== actions.commitId || request.baseBranch !== actions.baseBranch
      || !Object.isNull(request.accountId) && request.accountId !== actions.accountId)
      return PullRequestActionOutcome.Changed;
    if (request.action === PullRequestAction.Close)
      return actions.canClose ? null : PullRequestActionOutcome.Changed;
    if (request.action !== PullRequestAction.Merge)
      return Object.isNull(actions.reviewBlock) ? null : PullRequestActionOutcome.Changed;
    if (!actions.mergeMethods.some(t => t === request.mergeMethod))
      return PullRequestActionOutcome.Changed;
    const isAgreed: boolean = actions.unmetRules.length === 0
      || actions.canSkipRules && actions.unmetRules.every(t => request.skippedRules.some(own => own.isSame(t)));
    return isAgreed ? null : PullRequestActionOutcome.RulesChanged;
  }
}
