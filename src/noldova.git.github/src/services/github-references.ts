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
import { type HostItem, HostItemList, type HostReference, type HostReferenceList } from "@noldova/git.hosting.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { GraphAnswer } from "../models/graph-answer.ts";
import { GraphItem } from "../models/graph-item.ts";
import { GraphQuery } from "../models/graph-query.ts";
import { ReferenceRead } from "../models/reference-read.ts";
import { Resources } from "../resources.ts";
import type { GraphValues } from "../types/graph-values.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubReferences {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
  }

  public async readAsync(list: HostReferenceList, signal: AbortSignal): Promise<HostItemList> {
    const reads: readonly ReferenceRead[] = list.references.flatMap(t => GitHubReferences.readOf(t));
    const groups: ReadonlyMap<string, readonly ReferenceRead[]> = await this.groupAsync(reads, signal);
    const failures: readonly (MethodFailureException | null)[] = await Promise.all([...groups].map(([token, own]) => this.readGroupAsync(token, own, signal)));
    signal.throwIfAborted();
    const [failure] = failures;
    if (failures.every(t => !Object.isNull(t)) && failure instanceof MethodFailureException)
      throw failure;
    return new HostItemList(reads.map(t => t.item).filter(t => !Object.isNull(t)));
  }

  private async groupAsync(reads: readonly ReferenceRead[], signal: AbortSignal): Promise<ReadonlyMap<string, readonly ReferenceRead[]>> {
    const repositories: ReadonlyMap<string, readonly ReferenceRead[]> = Map.groupBy(reads,
      t => Resources.formatRepositoryName(t.repository.host, t.repository.repositoryPath).toLowerCase());
    const tokens: Map<string, string | null> = new Map();
    await Promise.all([...repositories].map(async ([name, own]) => {
      for (const { repository } of own.slice(0, 1))
        tokens.set(name, await this.tokenOfAsync(repository, signal));
    }));
    signal.throwIfAborted();
    const groups: Map<string, readonly ReferenceRead[]> = new Map();
    for (const [name, own] of repositories) {
      const token: string | null = tokens.get(name) ?? null;
      if (!Object.isNull(token))
        groups.set(token, [...groups.get(token) ?? [], ...own]);
    }
    return groups;
  }

  private async tokenOfAsync(repository: GitHubRepository, signal: AbortSignal): Promise<string | null> {
    try {
      return await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      return null;
    }
  }

  private async readGroupAsync(token: string, reads: readonly ReferenceRead[], signal: AbortSignal): Promise<MethodFailureException | null> {
    let failure: MethodFailureException | null = null;
    try {
      for (let start: number = 0; start < reads.length && !this.api.isGraphNearLimit(token); start += Resources.graphReferenceBatch)
        for (const [host, own] of Map.groupBy(reads.slice(start, start + Resources.graphReferenceBatch), t => t.repository.host))
          await this.askAsync(host, token, own, signal);
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      if (GitHubApi.isUnauthorized(error))
        await this.tokens.refusedAsync(token);
      failure = error;
    }
    if (!this.tokens.holds(token)) {
      for (const read of reads)
        read.item = null;
    }
    return reads.some(t => !Object.isNull(t.item)) ? null : failure;
  }

  private async askAsync(host: string, token: string, reads: readonly ReferenceRead[], signal: AbortSignal): Promise<void> {
    const variables: GraphValues = new Map(reads.flatMap((t, index) =>
      [...GraphQuery.variablesOf(index, t.repository, new Map([[Resources.numberField, t.reference.number]]))]));
    const answer: JsonReader = await this.api.queryAsync(token, GraphQuery.items.textFor(reads.length), Object.fromEntries(variables), signal, host);
    const graph: GraphAnswer = GitHubApi.read(() => new GraphAnswer(answer));
    for (const [index, read] of reads.entries()) {
      const alias: string = GraphQuery.aliasOf(index);
      if (Object.isNull(graph.failureAt(alias)))
        read.item = GitHubReferences.itemOf(read.reference, () => graph.at(alias).readNullableObject(Resources.graphItemField));
    }
  }

  private static readOf(reference: HostReference): readonly ReferenceRead[] {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    return Object.isNull(repository) ? [] : [new ReferenceRead(reference, repository)];
  }

  private static itemOf(reference: HostReference, itemAt: () => JsonReader | null): HostItem | null {
    try {
      return GitHubApi.read(() => {
        const item: JsonReader | null = itemAt();
        return Object.isNull(item) ? null : GraphItem.of(reference, item);
      });
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      return null;
    }
  }
}
