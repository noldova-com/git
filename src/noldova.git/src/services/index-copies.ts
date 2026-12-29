/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { lstat, rm } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import type { IndexCopy } from "../models/index-copy.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// The refreshed copies of worktrees' indexes, by git folder. Git reads one in place of the index only while the index is the one the copy was made from.
export class IndexCopies {
  private readonly copies: Map<string, IndexCopy> = new Map();

  // Tells one index of a worktree from the next, or null when it can't be read.
  public static async markAsync(gitFolder: string): Promise<string | null> {
    const stats = await lstat(path.join(gitFolder, Resources.indexFile), { bigint: true }).catch(() => null);
    return Object.isNull(stats) || !stats.isFile() ? null : [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join();
  }

  // The copy that stands for the index as it is now, or null when git has to read the index itself.
  public async findAsync(gitFolder: string): Promise<IndexCopy | null> {
    const copy = this.copies.get(gitFolder) ?? null;
    return !Object.isNull(copy) && await IndexCopies.isCurrentAsync(gitFolder, copy) ? copy : null;
  }

  // Runs a read of git with the file it takes for the index, or null for the repository's own. Git takes an index file that is gone for an empty one, so a read whose copy
  // went meanwhile runs again, and so does one that failed with a copy or during which the index changed.
  public async readAsync(gitFolder: string, run: (indexFile: string | null) => Promise<ProgramResult>): Promise<ProgramResult> {
    const copy = await this.findAsync(gitFolder);
    if (Object.isNull(copy))
      return await run(null);
    const result = await run(copy.file);
    if ((result.exit.code === 0 || result.isTruncated) && await IndexCopies.isCurrentAsync(gitFolder, copy))
      return result;
    if (this.copies.get(gitFolder) === copy)
      await this.removeAsync(gitFolder);
    return await run(null);
  }

  public async saveAsync(gitFolder: string, copy: IndexCopy): Promise<void> {
    const before = this.copies.get(gitFolder);
    this.copies.set(gitFolder, copy);
    if (!Object.isUndefined(before))
      await IndexCopies.deleteAsync(before.file);
  }

  public async removeAsync(gitFolder: string): Promise<void> {
    const copy = this.copies.get(gitFolder);
    if (Object.isUndefined(copy))
      return;
    this.copies.delete(gitFolder);
    await IndexCopies.deleteAsync(copy.file);
  }

  // Removes a file. One that the system holds, as Windows does while git reads it, is left for the next start.
  public static async deleteAsync(file: string): Promise<void> {
    await rm(file, { force: true }).catch(() => undefined);
  }

  private static async isCurrentAsync(gitFolder: string, copy: IndexCopy): Promise<boolean> {
    return copy.mark === await IndexCopies.markAsync(gitFolder) && await FilePresence.existsAsync(copy.file).catch(() => false);
  }
}
