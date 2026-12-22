/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostingNames, HostPullRequestBatch, HostPullRequestBatchEntry, type PullRequestBatchQuery,
  PullRequestReadFailure } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { BatchRead } from "../models/batch-read.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { GraphAnswer } from "../models/graph-answer.ts";
import { GraphQuery } from "../models/graph-query.ts";
import { Resources } from "../resources.ts";
import type { GraphValues } from "../types/graph-values.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubPullRequestBatch {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
  }

  public async readAsync(query: PullRequestBatchQuery, signal: AbortSignal): Promise<HostPullRequestBatch> {
    const count: number = query.references.length;
    const places: readonly (BatchRead | null)[] = [
      ...query.references.map(t => GitHubPullRequestBatch.readOf(GitHubRepository.ofReference(t), t.number, null)),
      ...query.branches.map(t => GitHubPullRequestBatch.readOf(GitHubRepository.parse(t.host, t.path), null, t.branch))
    ];
    const groups: ReadonlyMap<string, readonly BatchRead[]> = await this.groupAsync(places.filter(t => !Object.isNull(t)), signal);
    const outcomes: readonly (MethodFailureException | null)[] = await Promise.all([...groups]
      .map(([token, reads]) => this.readGroupAsync(token, reads, signal)));
    signal.throwIfAborted();
    const [failure] = outcomes;
    if (outcomes.every(t => !Object.isNull(t)) && failure instanceof MethodFailureException)
      throw failure;
    const entries: readonly HostPullRequestBatchEntry[] = places.map(t => t?.answer ?? HostPullRequestBatchEntry.failed(PullRequestReadFailure.OtherHost));
    return new HostPullRequestBatch(entries.slice(0, count), entries.slice(count));
  }

  private async groupAsync(reads: readonly BatchRead[], signal: AbortSignal): Promise<ReadonlyMap<string, readonly BatchRead[]>> {
    const repositories: ReadonlyMap<string, readonly BatchRead[]> = Map.groupBy(reads, t => t.repository.repositoryPath.toLowerCase());
    const groups: Map<string, readonly BatchRead[]> = new Map();
    await Promise.all([...repositories].map(async ([path, own]) => {
      try {
        const token: string | null = await this.tokens.tokenForAsync(Resources.host, path, signal);
        if (Object.isNull(token))
          GitHubPullRequestBatch.fail(own, PullRequestReadFailure.SignedOut);
        else
          groups.set(token, [...groups.get(token) ?? [], ...own]);
      }
      catch (error) {
        GitHubPullRequestBatch.failBy(own, error);
      }
    }));
    signal.throwIfAborted();
    return groups;
  }

  private async readGroupAsync(token: string, reads: readonly BatchRead[], signal: AbortSignal): Promise<MethodFailureException | null> {
    try {
      while (reads.some(t => t.isUnnumbered))
        await this.askAsync(token, reads.filter(t => t.isUnnumbered), GraphQuery.branches,
          t => new Map([[Resources.graphBranchVariable, t.branch], [Resources.graphAfterVariable, t.cursor]]), (t, answer) => t.takeNumber(answer), signal);
      await this.askAsync(token, reads.filter(t => t.isPending), GraphQuery.pullRequests,
        t => new Map([[Resources.numberField, t.number]]), (t, answer) => t.takePullRequest(answer), signal);
      while (reads.some(t => t.isPending))
        await this.askAsync(token, reads.filter(t => t.isPending), GraphQuery.checks,
          t => new Map([[Resources.commitField, t.headCommit], [Resources.graphAfterVariable, t.cursor]]), (t, answer) => t.takeMoreChecks(answer), signal);
      if (!this.tokens.holds(token))
        GitHubPullRequestBatch.fail(reads, PullRequestReadFailure.SignedOut);
      return null;
    }
    catch (error) {
      const isWhole: boolean = reads.every(t => t.isPending);
      const failure: MethodFailureException = GitHubPullRequestBatch.failBy(reads.filter(t => t.isPending), error);
      if (GitHubApi.isUnauthorized(failure))
        await this.tokens.refusedAsync(token);
      else if (this.tokens.holds(token))
        return isWhole ? failure : null;
      GitHubPullRequestBatch.fail(reads, PullRequestReadFailure.SignedOut);
      return isWhole && GitHubApi.isUnauthorized(failure) ? failure : null;
    }
  }

  private async askAsync(token: string, reads: readonly BatchRead[], query: GraphQuery, valuesOf: (read: BatchRead) => GraphValues,
    take: (read: BatchRead, answer: JsonReader) => void, signal: AbortSignal): Promise<void> {
    if (reads.length === 0)
      return;
    const variables: GraphValues = new Map(reads.flatMap((t, index) => [...GraphQuery.variablesOf(index, t.repository, valuesOf(t))]));
    const answer: JsonReader = await this.api.queryAsync(token, query.textFor(reads.length), Object.fromEntries(variables), signal);
    const graph: GraphAnswer = GitHubApi.read(() => new GraphAnswer(answer));
    for (const [index, read] of reads.entries()) {
      const failure: PullRequestReadFailure | null = graph.failureAt(GraphQuery.aliasOf(index));
      if (Object.isNull(failure))
        GitHubPullRequestBatch.take(read, () => take(read, graph.at(GraphQuery.aliasOf(index))));
      else
        read.fail(failure);
    }
  }

  private static readOf(repository: GitHubRepository | null, number: number | null, branch: string | null): BatchRead | null {
    return repository?.host === Resources.host ? new BatchRead(repository, number, branch) : null;
  }

  private static take(read: BatchRead, take: () => void): void {
    try {
      GitHubApi.read(take);
    }
    catch (error) {
      GitHubPullRequestBatch.failBy([read], error);
    }
  }

  private static fail(reads: readonly BatchRead[], failure: PullRequestReadFailure): void {
    for (const read of reads)
      read.fail(failure);
  }

  private static failBy(reads: readonly BatchRead[], error: unknown): MethodFailureException {
    if (!(error instanceof MethodFailureException))
      throw error;
    if (GitHubApi.isUnauthorized(error)) {
      GitHubPullRequestBatch.fail(reads, PullRequestReadFailure.SignedOut);
      return error;
    }
    const until: unknown = error.failure.details?.[HostingNames.rateLimitedUntilDetail];
    for (const read of reads)
      if (Object.isNumber(until))
        read.fail(PullRequestReadFailure.RateLimited, until);
      else
        read.fail(PullRequestReadFailure.Unavailable);
    return error;
  }
}
