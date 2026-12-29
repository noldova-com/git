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
  private left: number = Resources.eventRequests;

  public constructor(api: GitHubApi, turns: ReadTurns, repository: GitHubRepository, token: string, signal: AbortSignal) {
    this.api = api;
    this.turns = turns;
    this.repository = repository;
    this.token = token;
    this.signal = signal;
  }

  public get remaining(): number {
    return this.left;
  }

  public get isNearLimit(): boolean {
    return this.api.isNearLimit(this.token);
  }

  public getAsync(rest: string): Promise<JsonReader | null> {
    return this.takeAsync(() => this.api.getAsync(this.repository.host, this.repository.pathOf(rest), this.token, this.signal));
  }

  public confirmRepositoryAsync(): Promise<JsonReader | null> {
    return this.takeAsync(() => this.api.confirmAsync(this.repository.host, this.repository.path, this.token, this.signal));
  }

  public confirmAsync(rest: string): Promise<JsonReader | null> {
    return this.takeAsync(() => this.api.confirmAsync(this.repository.host, this.repository.pathOf(rest), this.token, this.signal));
  }

  private takeAsync(readAsync: () => Promise<JsonReader | null>): Promise<JsonReader | null> {
    this.left--;
    return this.turns.takeAsync(false, this.signal, readAsync);
  }
}
