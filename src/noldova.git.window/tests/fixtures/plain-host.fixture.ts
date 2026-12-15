/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type Signal } from "@angular/core";

import type { IGitPullRequests } from "../../src/app/interfaces/i-git-pull-requests.ts";
import type { GitPullRequestList } from "../../src/app/models/git-pull-request-list.ts";

export class PlainHost implements IGitPullRequests {
  private readonly list: Signal<GitPullRequestList | null> = signal(null);

  public readonly hostName: string = "Azure DevOps";
  public readonly signInPage: string = "git-azure-devops.accounts";

  public claims(): boolean {
    return true;
  }

  public listFor(): Signal<GitPullRequestList | null> {
    return this.list;
  }

  public refresh(): void {
  }
}
