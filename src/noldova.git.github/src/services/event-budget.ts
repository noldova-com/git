/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import type { GitHubApi } from "./github-api.ts";

export class EventBudget {
  private readonly api: GitHubApi;
  private left: number = Resources.eventRequests;
  private lowUntil: number | null = null;
  private hasWithheld: boolean = false;

  public constructor(api: GitHubApi) {
    this.api = api;
  }

  public get readsLeft(): number {
    return Math.floor(this.left / Resources.requestsPerRead);
  }

  public get isCut(): boolean {
    return this.hasWithheld;
  }

  public get waitsUntil(): number | null {
    return this.lowUntil;
  }

  public mayAsk(token: string): boolean {
    this.lowUntil ??= this.api.lowUntil(token);
    if (!Object.isNull(this.lowUntil) || this.left === 0) {
      this.hasWithheld = true;
      return false;
    }
    this.left--;
    return true;
  }
}
