/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { chmod, link, lstat, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import process from "node:process";

import "@noldova/context.core";

import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import { FilterOptionsReader } from "./filter-options.reader.ts";
import { OperationReader } from "./operation.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Refreshes what a repository's index remembers of its files' times, which makes git status fast again, without holding git's lock while git reads the files: git refreshes a
// private copy, and the copy takes the index's place only when the index is still, byte for byte, the one it was made from. Whatever is unusual is left to git.
export class IndexRefresher {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.refreshIndexArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.longWriteMilliseconds);
  private static readonly COMPUTER: string = createHash("sha256").update(hostname()).digest("hex").slice(0, 8);
  private readonly runner: ProgramRunner;
  private readonly filters: FilterOptionsReader;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
    this.filters = new FilterOptionsReader(runner);
  }

  // Tells one index of a worktree from the next, or null when there is none.
  public static async markAsync(gitFolder: string): Promise<string | null> {
    const stats = await IndexRefresher.statsAsync(path.join(gitFolder, Resources.indexFile));
    return Object.isNull(stats) ? null : [stats.dev, stats.ino, stats.size, stats.mtimeNs].join();
  }

  // Answers whether the refreshed index took the index's place. Git's run gives way to any other read of the worktree, with a RunYieldedException.
  public async refreshAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<boolean> {
    const index = path.join(folders.gitFolder, Resources.indexFile);
    const copy = path.join(folders.gitFolder, `${Resources.indexCopyPrefix}${IndexRefresher.COMPUTER}-${process.pid}-${randomUUID()}`);
    try {
      // The time is read before the bytes, so an index replaced in between gives its bytes an earlier time, never a later one.
      const stats = await lstat(index, { bigint: true });
      if (!IndexRefresher.isOwnFile(stats) || await FilePresence.existsAsync(path.join(folders.gitFolder, Resources.indexLockFile))
        || !Object.isNull(await OperationReader.readAsync(folders.gitFolder)))
        return false;
      const bytes = await readFile(index);
      // A filter the repository itself sets never runs unasked, and without it git would take the files' own bytes for changes.
      if (IndexRefresher.isUnusual(bytes) || (await this.filters.readAsync(folders.top, signal)).length > 0)
        return false;
      try {
        if (!await IndexRefresher.copyAsync(copy, bytes, stats))
          return false;
        const result = await this.runner.statusLanes.runAsync(folders.top, true, signal, stop => this.runner.runAsync(
          ProgramRun.refreshIndex(IndexRefresher.ARGUMENTS, folders.top, copy, IndexRefresher.LIMITS, stop)));
        if (!Resources.refreshIndexExitCodes.includes(result.exit.code) || (await readFile(copy)).equals(bytes))
          return false;
        await chmod(copy, Number(stats.mode & 0o7777n));
        const refreshed = await lstat(copy, { bigint: true });
        // In the queue of the module's own writes, so none of them meets the lock.
        return refreshed.uid === stats.uid && refreshed.gid === stats.gid
          && await this.runner.writes.runAsync(folders.commonGitFolder, () => IndexRefresher.replaceAsync(index, bytes, copy));
      } finally {
        // A git stopped at its time limit leaves its own lock beside the copy.
        await IndexRefresher.removeAsync(`${copy}${Resources.lockExtension}`);
        await IndexRefresher.removeAsync(copy);
      }
    } catch (error) {
      if (!FilePresence.isUnreadable(error))
        throw error;
      return false;
    }
  }

  // Removes the copies an ended process of this computer left, and with one the lock it was about to put in place, which is the same file.
  public static async removeLeftoversAsync(gitFolder: string): Promise<void> {
    for (const name of await readdir(gitFolder).catch(() => [])) {
      const [, computer, id] = Resources.indexCopyPattern.exec(name) ?? [];
      // One that can't be removed now is left for the next start.
      if (computer === IndexRefresher.COMPUTER && !IndexRefresher.isRunning(Number(id)))
        await IndexRefresher.removeLeftoverAsync(path.join(gitFolder, name), path.join(gitFolder, Resources.indexLockFile)).catch(() => undefined);
    }
  }

  private static async removeLeftoverAsync(copy: string, lock: string): Promise<void> {
    const [own, held] = [await IndexRefresher.statsAsync(copy), await IndexRefresher.statsAsync(lock)];
    if (!Object.isNull(own) && !Object.isNull(held) && own.ino === held.ino && own.dev === held.dev)
      await IndexRefresher.removeAsync(lock);
    await IndexRefresher.removeAsync(copy);
  }

  private static async statsAsync(file: string): Promise<BigIntStats | null> {
    return await lstat(file, { bigint: true }).catch(() => null);
  }

  // Git compares a file's content when the file isn't older than its index, so the copy's time is the index's, rounded down: a later one would let a change made right after the
  // index was written pass for none. Answers whether the disk kept that time.
  private static async copyAsync(copy: string, bytes: Buffer, stats: BigIntStats): Promise<boolean> {
    await writeFile(copy, bytes, { flag: "wx", mode: Number(stats.mode & 0o777n) });
    const seconds = Number(stats.mtimeNs / 1_000_000_000n);
    await utimes(copy, seconds, seconds);
    return (await lstat(copy, { bigint: true })).mtimeNs <= stats.mtimeNs;
  }

  // Takes git's own lock by a link, which fails when there is one, and gives the lock the index's name, which ends it: git does the same with the index it writes.
  private static async replaceAsync(index: string, bytes: Buffer, copy: string): Promise<boolean> {
    const lock = path.join(path.dirname(index), Resources.indexLockFile);
    await link(copy, lock);
    try {
      if ((await readFile(index)).equals(bytes)) {
        await rename(lock, index);
        return true;
      }
    } catch (error) {
      await IndexRefresher.removeAsync(lock);
      throw error;
    }
    await IndexRefresher.removeAsync(lock);
    return false;
  }

  private static isOwnFile(stats: BigIntStats): boolean {
    return stats.isFile() && stats.nlink === 1n && (Object.isUndefined(process.getuid) || stats.uid === BigInt(process.getuid()));
  }

  // The parts follow one another up to the checksum, each a name, a length and its bytes, so a file's name that holds a part's name isn't taken for one.
  private static isUnusual(bytes: Buffer): boolean {
    if (bytes.toString("latin1", 0, Resources.indexSignature.length) !== Resources.indexSignature)
      return true;
    return Resources.unusualIndexParts.some(part => {
      for (let at = bytes.indexOf(part, 0, "latin1"); at >= 0; at = bytes.indexOf(part, at + 1, "latin1"))
        if (IndexRefresher.isPart(bytes, at))
          return true;
      return false;
    });
  }

  private static isPart(bytes: Buffer, at: number): boolean {
    let next = at;
    while (next + Resources.indexPartHeaderBytes <= bytes.length) {
      next += Resources.indexPartHeaderBytes + bytes.readUInt32BE(next + Resources.indexPartLengthAt);
      if (Resources.indexChecksumBytes.includes(bytes.length - next))
        return true;
    }
    return false;
  }

  private static isRunning(id: number): boolean {
    try {
      return process.kill(id, 0);
    } catch (error) {
      return !(error instanceof Error && "code" in error && error.code === "ESRCH");
    }
  }

  // Tries again for a moment, as a virus scanner on Windows can hold a new file.
  private static async removeAsync(file: string): Promise<void> {
    await rm(file, { force: true, recursive: true, maxRetries: Resources.indexRemoveTries, retryDelay: Resources.indexRemoveMilliseconds });
  }
}
