/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { GitStatus, StatusEntry } from "@noldova/git.protocol";

import { FolderTakenException } from "../../src/exceptions/folder-taken.exception.ts";
import { GitPath } from "../../src/models/git-path.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import type { RepositoryFixture } from "./repository.fixture.ts";

// Runs a write for every choice of a repository's changed rows. Each one either leaves the rows that weren't chosen, and every index entry but the chosen ones,
// exactly as they were, or is refused and leaves the whole index as it was.
export class PartialWrites {
  private readonly repository: RepositoryFixture;
  private readonly readAsync: () => Promise<readonly [RepositoryFolders, GitStatus]>;
  private readonly rowOf: (entry: StatusEntry) => string | null;
  private readonly runAsync: (paths: readonly GitPath[], folders: RepositoryFolders, status: GitStatus) => Promise<void>;

  public constructor(repository: RepositoryFixture, readAsync: () => Promise<readonly [RepositoryFolders, GitStatus]>, rowOf: (entry: StatusEntry) => string | null,
    runAsync: (paths: readonly GitPath[], folders: RepositoryFolders, status: GitStatus) => Promise<void>) {
    this.repository = repository;
    this.readAsync = readAsync;
    this.rowOf = rowOf;
    this.runAsync = runAsync;
  }

  // The choices the write took, each as its rows' texts.
  public async takenAsync(): Promise<readonly string[]> {
    const file = path.join(this.repository.gitFolder, "index");
    const saved = await readFile(file);
    const before = await this.entriesAsync();
    const taken: string[] = [];
    const count = this.rowsOf((await this.readAsync())[1]).length;
    for (let choice = 1; choice < 2 ** count; choice++) {
      await writeFile(file, saved);
      const [folders, status] = await this.readAsync();
      const rows = this.rowsOf(status);
      const chosen = rows.filter((_, index) => (choice & 2 ** index) !== 0);
      const label = chosen.map(t => this.rowOf(t)).join(", ");
      try {
        await this.runAsync(chosen.map(t => new GitPath(t.path, t.pathBytes)), folders, status);
      } catch (error) {
        assert.ok(error instanceof FolderTakenException, `${label}: ${String(error)}`);
        assert.deepEqual(await this.entriesAsync(), before, label);
        continue;
      }
      assert.deepEqual(this.rowsOf((await this.readAsync())[1]).map(t => this.rowOf(t)), rows.filter(t => !chosen.includes(t)).map(t => this.rowOf(t)), label);
      const after = await this.entriesAsync();
      const own = new Set(chosen.flatMap(t => [t.path, t.originalPath]));
      const changed = [...before.filter(t => !after.includes(t)), ...after.filter(t => !before.includes(t))].map(t => t.slice(t.indexOf("\t") + 1));
      assert.deepEqual(changed.filter(t => !own.has(t)), [], label);
      taken.push(label);
    }

    return taken;
  }

  // The index's entries, each with its mode, id, stage and path, also those git add -N marked.
  private async entriesAsync(): Promise<readonly string[]> {
    return (await this.repository.runGitAsync(["ls-files", "--stage", "-z"])).split("\0").slice(0, -1);
  }

  private rowsOf(status: GitStatus): readonly StatusEntry[] {
    return status.entries.filter(t => !Object.isNull(this.rowOf(t)));
  }
}
