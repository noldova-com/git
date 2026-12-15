/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type Signal } from "@angular/core";
import "@noldova/context.core";
import type { GitRemote } from "@noldova/git.protocol";

import type { IGitPullRequests } from "../../src/app/interfaces/i-git-pull-requests.ts";
import type { GitPullRequestList } from "../../src/app/models/git-pull-request-list.ts";

export class FollowedHost implements IGitPullRequests {
  private readonly list: Signal<GitPullRequestList | null> = signal(null);
  private readonly server: string;

  public readonly calls: string[] = [];
  public readonly hostName: string = "GitHub";
  public readonly signInPage: string = "git-github.account";
  public fault: Error | null = null;

  public constructor(server: string = "github.com") {
    this.server = server;
  }

  public claims(remote: GitRemote): boolean {
    return remote.host === this.server;
  }

  public listFor(): Signal<GitPullRequestList | null> {
    return this.list;
  }

  public refresh(): void {
  }

  public follow(folder: string, remote: GitRemote): () => void {
    return this.start(`list ${folder} ${String(remote.path)}`);
  }

  public followReviews(remote: GitRemote): () => void {
    return this.start(`reviews ${String(remote.path)}`);
  }

  private start(line: string): () => void {
    if (!Object.isNull(this.fault))
      throw this.fault;
    this.calls.push(`follow ${line}`);
    return () => {
      this.calls.push(`leave ${line}`);
      if (!Object.isNull(this.fault))
        throw this.fault;
    };
  }
}
