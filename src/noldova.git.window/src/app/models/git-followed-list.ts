/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitRemote } from "@noldova/git.protocol";

import type { IGitPullRequests } from "../interfaces/i-git-pull-requests.ts";

export class GitFollowedList {
  private readonly folder: string;
  private readonly remote: GitRemote;
  private readonly isReviews: boolean;
  private leaveHost: (() => void) | undefined = undefined;

  public readonly host: IGitPullRequests;

  public constructor(host: IGitPullRequests, folder: string, remote: GitRemote, isReviews: boolean) {
    this.host = host;
    this.folder = folder;
    this.remote = remote;
    this.isReviews = isReviews;
  }

  public get key(): string {
    return JSON.stringify([this.isReviews, this.remote.host, this.remote.path]);
  }

  public start(): void {
    this.leaveHost = this.isReviews ? this.host.followReviews?.(this.remote) : this.host.follow?.(this.folder, this.remote);
  }

  public leave(): void {
    this.leaveHost?.();
    this.leaveHost = undefined;
  }
}
