/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";

import type { GitHubRepository } from "../models/github-repository.ts";
import { Resources } from "../resources.ts";
import type { GitHubApi } from "./github-api.ts";
import type { ReadTurns } from "./read-turns.ts";

export class EventRequests {
  private readonly api: GitHubApi;
  private readonly turns: ReadTurns;
  private readonly repository: GitHubRepository;
  private readonly token: string;
  private readonly signal: AbortSignal;
  private readonly canWait: boolean;
  private left: number = Resources.eventRequests;
  private hasWithheld: boolean = false;

  public constructor(api: GitHubApi, turns: ReadTurns, repository: GitHubRepository, token: string, signal: AbortSignal, canWait: boolean) {
    this.api = api;
    this.turns = turns;
    this.repository = repository;
    this.token = token;
    this.signal = signal;
    this.canWait = canWait;
  }

  public get readsLeft(): number {
    return Math.floor(this.left / Resources.requestsPerRead);
  }

  public get isCut(): boolean {
    return this.hasWithheld;
  }

  public readRepositoryAsync(): Promise<JsonReader | null> {
    return this.takeAsync(this.repository.path);
  }

  public readAsync(rest: string): Promise<JsonReader | null> {
    return this.takeAsync(this.repository.pathOf(rest));
  }

  private takeAsync(path: string): Promise<JsonReader | null> {
    return this.turns.takeAsync(false, this.signal, async () => {
      if (this.canWait && this.api.isNearLimit(this.token) || this.left < Resources.requestsPerRead) {
        this.hasWithheld = true;
        return null;
      }
      this.left -= Resources.requestsPerRead;
      let asked: number = 0;
      try {
        return await this.api.confirmAsync(this.repository.host, path, this.token, this.signal, () => asked++);
      }
      finally {
        this.left += Resources.requestsPerRead - asked;
      }
    });
  }
}
