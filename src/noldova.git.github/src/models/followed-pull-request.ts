/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { HostReference } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import { GitHubRepository } from "./github-repository.ts";

export class FollowedPullRequest {
  public readonly key: string;
  public readonly repository: GitHubRepository;
  public readonly number: number;

  private constructor(repository: GitHubRepository, number: number) {
    this.key = Resources.formatPullRequestAddress(repository.repositoryPath, number).toLowerCase();
    this.repository = repository;
    this.number = number;
  }

  public static of(reference: HostReference): FollowedPullRequest | null {
    const repository: GitHubRepository | null = GitHubRepository.ofReference(reference);
    return Object.isNull(repository) || repository.host !== Resources.host ? null : new FollowedPullRequest(repository, reference.number);
  }

  public get address(): string {
    return Resources.formatPullRequestAddress(this.repository.repositoryPath, this.number);
  }
}
