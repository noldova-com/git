/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { chmod, link, lstat, readdir, readFile, rename, unlink, utimes, writeFile } from "node:fs/promises";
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
import { OperationReader } from "./operation.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Refreshes what a repository's index remembers of its files' times, which makes git status fast again, without holding git's lock while git reads the files: git refreshes a
// private copy, and the copy takes the index's place only when the index is still, byte for byte, the one it was made from. Whatever is unusual is left to git.
export class IndexRefresher {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.refreshIndexArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.longWriteMilliseconds);
  private static readonly COMPUTER: string = createHash("sha256").update(hostname()).digest("hex").slice(0, 8);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // Answers whether the refreshed index took the index's place.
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
      if (IndexRefresher.isUnusual(bytes))
        return false;
      try {
        await IndexRefresher.copyAsync(copy, bytes, stats);
        const result = await this.runner.runAsync(ProgramRun.refreshIndex(IndexRefresher.ARGUMENTS, folders.top, copy, IndexRefresher.LIMITS, signal));
        if (!Resources.refreshIndexExitCodes.includes(result.exit.code ?? -1) || (await readFile(copy)).equals(bytes))
          return false;
        await chmod(copy, Number(stats.mode & 0o7777n));
        const refreshed = await lstat(copy, { bigint: true });
        return refreshed.uid === stats.uid && refreshed.gid === stats.gid && await IndexRefresher.replaceAsync(index, bytes, copy);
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
  public static async cleanAsync(gitFolder: string): Promise<void> {
    const lock = path.join(gitFolder, Resources.indexLockFile);
    for (const name of await readdir(gitFolder)) {
      const [, computer, id] = Resources.indexCopyPattern.exec(name) ?? [];
      if (computer !== IndexRefresher.COMPUTER || IndexRefresher.isRunning(Number(id)))
        continue;
      const copy = path.join(gitFolder, name);
      const [own, held] = await Promise.all([copy, lock].map(t => lstat(t, { bigint: true }).catch(() => null)));
      if (!Object.isNull(own ?? null) && own?.ino === held?.ino && own?.dev === held?.dev)
        await IndexRefresher.removeAsync(lock);
      await IndexRefresher.removeAsync(copy);
    }
  }

  // Git compares a file's content when the file isn't older than its index, so the copy's time is the index's, rounded down: a later one would let a change made right after the
  // index was written pass for none.
  private static async copyAsync(copy: string, bytes: Buffer, stats: BigIntStats): Promise<void> {
    await writeFile(copy, bytes, { flag: "wx", mode: Number(stats.mode & 0o777n) });
    const seconds = Number(stats.mtimeNs / 1_000_000_000n);
    await utimes(copy, seconds, seconds);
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

  // Finds the name of a part followed by a length that fits in the file. A file's name can look the same by chance, and such an index is only left alone.
  private static isUnusual(bytes: Buffer): boolean {
    if (bytes.toString("latin1", 0, Resources.indexSignature.length) !== Resources.indexSignature)
      return true;
    return Resources.unusualIndexParts.some(part => {
      for (let at = bytes.indexOf(part, 0, "latin1"); at >= 0; at = bytes.indexOf(part, at + 1, "latin1")) {
        const start = at + Resources.indexPartHeaderBytes;
        if (start <= bytes.length && start + bytes.readUInt32BE(at + part.length) <= bytes.length)
          return true;
      }
      return false;
    });
  }

  private static isRunning(id: number): boolean {
    try {
      return process.kill(id, 0);
    } catch (error) {
      return !(error instanceof Error && "code" in error && error.code === "ESRCH");
    }
  }

  private static async removeAsync(file: string): Promise<void> {
    try {
      await unlink(file);
    } catch (error) {
      if (!FilePresence.isGone(error))
        throw error;
    }
  }
}
