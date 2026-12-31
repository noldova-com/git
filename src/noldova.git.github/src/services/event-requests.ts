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
import type { EventBudget } from "./event-budget.ts";
import type { GitHubApi } from "./github-api.ts";
import type { ReadTurns } from "./read-turns.ts";

export class EventRequests {
  private readonly api: GitHubApi;
  private readonly turns: ReadTurns;
  private readonly budget: EventBudget;
  private readonly repository: GitHubRepository;
  private readonly token: string;
  private readonly signal: AbortSignal;
  private hidden: boolean = false;

  public constructor(api: GitHubApi, turns: ReadTurns, budget: EventBudget, repository: GitHubRepository, token: string, signal: AbortSignal) {
    this.api = api;
    this.turns = turns;
    this.budget = budget;
    this.repository = repository;
    this.token = token;
    this.signal = signal;
  }

  public get readsLeft(): number {
    return this.budget.readsLeft;
  }

  public get isCut(): boolean {
    return this.budget.isCut;
  }

  // Whether the last read of the repository gave none, as for one the account can't see.
  public get isHidden(): boolean {
    return this.hidden;
  }

  public async readRepositoryAsync(): Promise<JsonReader | null> {
    const repository: JsonReader | null = await this.takeAsync(this.repository.path);
    this.hidden = Object.isNull(repository);
    return repository;
  }

  public readAccountAsync(): Promise<JsonReader | null> {
    return this.takeAsync(Resources.signedInUserPath);
  }

  public readUserAsync(id: number): Promise<JsonReader | null> {
    return this.takeAsync(Resources.formatUserPath(id));
  }

  public readAsync(rest: string): Promise<JsonReader | null> {
    return this.takeAsync(this.repository.pathOf(rest));
  }

  private takeAsync(path: string): Promise<JsonReader | null> {
    return this.turns.takeAsync(false, this.signal,
      () => this.api.confirmAsync(this.repository.host, path, this.token, this.signal, t => this.budget.mayAsk(t)));
  }
}
