/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { RepositoryFixture } from "./repository.fixture.ts";

// A repository as it was once it was prepared, with all that lies beside it. Each test gets it back in the same place, so nothing that names a path is made again.
export class SavedRepository {
  private static readonly PREFIX: string = "noldova-git-saved-";
  private readonly repository: RepositoryFixture;
  private readonly copy: string;

  private constructor(repository: RepositoryFixture, copy: string) {
    this.repository = repository;
    this.copy = copy;
  }

  public static async createAsync(repository: RepositoryFixture): Promise<SavedRepository> {
    await SavedRepository.removeSampleHooksAsync(repository.root);
    const saved = new SavedRepository(repository, await mkdtemp(path.join(tmpdir(), SavedRepository.PREFIX)));
    await cp(repository.root, saved.copy, { recursive: true });
    return saved;
  }

  public async restoreAsync(): Promise<void> {
    await rm(this.repository.root, { recursive: true, force: true });
    await cp(this.copy, this.repository.root, { recursive: true });
  }

  public async disposeAsync(): Promise<void> {
    await Promise.all([this.repository.disposeAsync(), rm(this.copy, { recursive: true, force: true })]);
  }

  // Git runs none of them, and they are most of the files a new repository has.
  private static async removeSampleHooksAsync(root: string): Promise<void> {
    const samples = (await readdir(root, { recursive: true })).filter(t => t.endsWith(".sample"));
    await Promise.all(samples.map(t => rm(path.join(root, t))));
  }
}
