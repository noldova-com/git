/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { IRuntimePartContext } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { IndexCopy } from "../models/index-copy.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import { FilterOptionsReader } from "./filter-options.reader.ts";
import { HooksOffReader } from "./hooks-off.reader.ts";
import { IndexCopies } from "./index-copies.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Has git refresh what an index remembers of its files' times, which makes git status fast again, in a private copy in the module's work folder. The repository's own index is
// only read, and no lock is taken beside it.
export class IndexRefresher {
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.refreshIndexArguments);
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.longWriteMilliseconds);
  private readonly runner: ProgramRunner;
  private readonly context: Pick<IRuntimePartContext, "getWorkFolderAsync">;
  private readonly filters: FilterOptionsReader;
  private readonly hooks: HooksOffReader;

  public constructor(runner: ProgramRunner, context: Pick<IRuntimePartContext, "getWorkFolderAsync">) {
    this.runner = runner;
    this.context = context;
    this.filters = new FilterOptionsReader(runner);
    this.hooks = new HooksOffReader(runner, context);
  }

  // Removes the copies an earlier run of the app left.
  public async clearAsync(): Promise<void> {
    await rm(await this.folderAsync(), { recursive: true, force: true }).catch((error: unknown) => {
      if (!FilePresence.isUnreadable(error))
        throw error;
    });
  }

  // Answers whether git reads a refreshed copy from now on, which it doesn't when the index changed meanwhile or the hooks can't be switched off. Gives way to any other read of
  // the worktree, with a RunYieldedException.
  public async refreshAsync(folders: RepositoryFolders, signal: AbortSignal): Promise<boolean> {
    const mark = await IndexCopies.markAsync(folders.gitFolder);
    const [filters, off] = await Promise.all([this.filters.readAsync(folders.top, signal), this.hooks.readAsync(folders.top, signal)]);
    if (Object.isNull(mark) || mark === Resources.missingFingerprint || Object.isNull(off))
      return false;
    const folder = await this.folderAsync();
    await mkdir(folder, { recursive: true, mode: Resources.privateFolderMode });
    const file = path.join(folder, randomUUID());
    let isSaved = false;
    try {
      const before = await this.runner.indexCopies.findAsync(folders.gitFolder);
      await IndexRefresher.copyAsync(before?.file ?? path.join(folders.gitFolder, Resources.indexFile), file);
      if (await IndexCopies.markAsync(folders.gitFolder) !== mark)
        return false;
      const result = await this.runner.statusLanes.runAsync(folders.top, true, signal, stop => this.runner.runAsync(
        ProgramRun.readGit(IndexRefresher.ARGUMENTS.withSettings([...filters, ...off]), folders.top, IndexRefresher.LIMITS, stop).withIndex(file)));
      if (!Resources.refreshIndexExitCodes.includes(result.exit.code))
        throw new GitFailedException(Resources.updateIndexCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
      signal.throwIfAborted();
      isSaved = true;
      await this.runner.indexCopies.saveAsync(folders.gitFolder, new IndexCopy(file, mark));
      return true;
    } finally {
      // A git stopped at its time limit leaves its own lock beside the copy.
      await IndexCopies.deleteAsync(`${file}${Resources.lockExtension}`);
      if (!isSaved)
        await IndexCopies.deleteAsync(file);
    }
  }

  // Git compares a file's content when the file isn't older than its index, so the copy's time is the index's, rounded down: a later one would let a change made right after the
  // index was written pass for none. The time is read before the bytes, so an index replaced in between gives its bytes an earlier time.
  private static async copyAsync(from: string, to: string): Promise<void> {
    const { mtimeMs } = await lstat(from);
    await writeFile(to, await readFile(from), { flag: "wx", mode: Resources.privateFileMode });
    const seconds = Math.floor(mtimeMs / Resources.millisecondsPerSecond);
    await utimes(to, seconds, seconds);
  }

  private async folderAsync(): Promise<string> {
    return path.join(await this.context.getWorkFolderAsync(), Resources.indexCopiesFolder);
  }
}
