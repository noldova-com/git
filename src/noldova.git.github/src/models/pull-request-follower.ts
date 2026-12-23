/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type HostReference, HostReferenceList } from "@noldova/git.hosting.protocol";

import { FollowedPullRequest } from "./followed-pull-request.ts";

export class PullRequestFollower {
  public readonly connection: number;
  public readonly window: number | null;
  public readonly references: ReadonlyMap<string, HostReference>;
  public readonly pullRequests: readonly FollowedPullRequest[];
  public readonly opened: string | null;

  public constructor(connection: number, window: number | null, references: readonly HostReference[], isOpened: boolean = false) {
    const kept: Map<string, HostReference> = new Map();
    const pullRequests: FollowedPullRequest[] = [];
    for (const reference of references) {
      const pullRequest: FollowedPullRequest | null = FollowedPullRequest.of(reference);
      if (Object.isNull(pullRequest) || kept.has(pullRequest.key))
        continue;
      kept.set(pullRequest.key, reference);
      pullRequests.push(pullRequest);
    }
    this.connection = connection;
    this.window = window;
    this.references = kept;
    this.pullRequests = pullRequests;
    const [first] = references;
    this.opened = isOpened && !Object.isUndefined(first) ? FollowedPullRequest.of(first)?.key ?? null : null;
  }

  public get place(): string {
    return JSON.stringify([this.connection, this.window]);
  }

  public with(other: PullRequestFollower): PullRequestFollower {
    return new PullRequestFollower(this.connection, this.window, [...this.references.values(), ...other.references.values()]);
  }

  public listOf(keeps: (key: string) => boolean): HostReferenceList {
    return new HostReferenceList([...this.references].filter(([key]) => keeps(key)).map(([, t]) => t));
  }
}
