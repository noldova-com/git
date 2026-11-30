/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { GitRuntimeClient } from "./git-runtime-client.ts";

interface HeldWatch {
  readonly folder: string;
}

export class GitFolderWatch {
  private readonly client: GitRuntimeClient;
  private held: HeldWatch | null = null;

  public constructor(client: GitRuntimeClient) {
    this.client = client;
  }

  public async watchAsync(folder: string): Promise<void> {
    if (this.held?.folder === folder)
      return;
    const watch: HeldWatch = { folder };
    this.held = watch;
    try {
      await this.client.watchAsync(folder);
    }
    catch (error) {
      if (this.held === watch)
        this.held = null;
      throw error;
    }
  }

  public async unwatchAsync(folder: string): Promise<void> {
    if (this.held?.folder === folder)
      this.held = null;
    await this.client.unwatchAsync(folder);
  }
}
