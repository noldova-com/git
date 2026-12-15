/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import type { IRepositoryIds } from "../interfaces/i-repository-ids.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";

export class GitHubRepositoryIds implements IRepositoryIds {
  private readonly api: GitHubApi;
  private readonly tokens: IGitHubTokens;

  public constructor(api: GitHubApi, tokens: IGitHubTokens) {
    this.api = api;
    this.tokens = tokens;
  }

  public async idOfAsync(path: string, signal: AbortSignal): Promise<string | null> {
    const repository: GitHubRepository | null = GitHubRepository.parse(Resources.host, path);
    const token: string | null = Object.isNull(repository) ? null : await this.tokens.tokenForAsync(repository.host, repository.repositoryPath, signal);
    if (Object.isNull(repository) || Object.isNull(token))
      return null;
    const answer: JsonReader | null = await this.api.getAsync(repository.host, repository.path, token, signal);
    return Object.isNull(answer) ? null : String(GitHubApi.read(() => answer.readInteger(Resources.idField)));
  }
}
