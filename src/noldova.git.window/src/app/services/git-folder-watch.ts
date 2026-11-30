/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { GitRuntimeClient } from "./git-runtime-client.ts";

interface FolderWatch {
  readonly folder: string;
  readonly started: Promise<void>;
}

export class GitFolderWatch {
  private readonly client: GitRuntimeClient;
  private current: FolderWatch | null = null;
  private last: string | null = null;
  private moves: number = 0;

  public constructor(client: GitRuntimeClient) {
    this.client = client;
  }

  public async watchAsync(folder: string): Promise<void> {
    const current: FolderWatch | null = this.current;
    if (current?.folder === folder) {
      const moves: number = this.moves;
      if (await GitFolderWatch.acceptedAsync(current) || moves !== this.moves)
        return;
      await this.watchAsync(folder);
      return;
    }
    if (folder !== this.last)
      this.moves++;
    this.last = folder;
    const watch: FolderWatch = { folder, started: this.client.watchAsync(folder) };
    this.current = watch;
    try {
      await watch.started;
    }
    catch (error) {
      if (this.current === watch)
        this.current = null;
      throw error;
    }
  }

  public async unwatchAsync(folder: string): Promise<void> {
    this.moves++;
    if (this.current?.folder === folder)
      this.current = null;
    await this.client.unwatchAsync(folder);
  }

  private static async acceptedAsync(watch: FolderWatch): Promise<boolean> {
    return await watch.started.then(() => true, () => false);
  }
}
