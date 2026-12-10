/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitFolderParams, GitNames, type GitRepositoryScan, type GitStatus, GitStatusParams } from "@noldova/git.protocol";

import { Wait } from "./wait.fixture.ts";

export class GitRootScans {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly asked: string[] = [];
  public readonly watched: string[] = [];

  private readonly held: Map<string, (answer: JsonValue | Error) => void> = new Map();
  private readonly statuses: ReadonlyMap<string, GitStatus>;

  public constructor(statuses: ReadonlyMap<string, GitStatus> = new Map()) {
    this.statuses = statuses;
    this.context.answer("requestAsync", async (method: string, params: unknown): Promise<JsonValue> => {
      const folder: string = method === GitNames.statusMethod ? GitStatusParams.fromJson(params).folder : GitFolderParams.fromJson(params).folder;
      if (method === GitNames.statusMethod)
        return this.statusOf(folder).toJson();
      if (method === GitNames.watchMethod || method === GitNames.unwatchMethod) {
        this.watched.push(`${method} ${folder}`);
        return null;
      }
      if (method !== GitNames.scanRepositoriesMethod)
        throw new Error(`No answer for ${method}.`);
      this.asked.push(folder);
      return new Promise<JsonValue>((resolve, reject) => this.held.set(folder, t => t instanceof Error ? reject(t) : resolve(t)));
    });
  }

  public async answerAsync(folder: string, answer: GitRepositoryScan | Error): Promise<void> {
    const settle: ((answer: JsonValue | Error) => void) | undefined = this.held.get(folder);
    if (Object.isUndefined(settle))
      throw new Error(`No scan of ${folder} is waiting.`);
    this.held.delete(folder);
    settle(answer instanceof Error ? answer : answer.toJson());
    await Wait.drainedAsync();
  }

  private statusOf(folder: string): GitStatus {
    const status: GitStatus | undefined = this.statuses.get(folder);
    if (Object.isUndefined(status))
      throw new Error(`No status of ${folder}.`);
    return status;
  }
}
