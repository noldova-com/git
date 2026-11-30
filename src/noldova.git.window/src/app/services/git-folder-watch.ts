/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { GitRuntimeClient } from "./git-runtime-client.ts";

export class GitFolderWatch {
  private readonly client: GitRuntimeClient;
  private held: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  public constructor(client: GitRuntimeClient) {
    this.client = client;
  }

  public async watchAsync(folder: string): Promise<void> {
    await this.runAsync(async () => {
      if (this.held === folder)
        return;
      await this.client.watchAsync(folder);
      this.held = folder;
    });
  }

  public async unwatchAsync(folder: string): Promise<void> {
    await this.runAsync(async () => {
      if (this.held === folder)
        this.held = null;
      await this.client.unwatchAsync(folder);
    });
  }

  private async runAsync(step: () => Promise<void>): Promise<void> {
    const next: Promise<void> = this.queue.then(step);
    this.queue = next.catch(() => undefined);
    await next;
  }
}
