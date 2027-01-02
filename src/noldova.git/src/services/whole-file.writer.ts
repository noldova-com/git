/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type BigIntStats, constants } from "node:fs";
import { type FileHandle, lstat, open, readFile, rename } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { FileChangedException } from "../exceptions/file-changed.exception.ts";
import { SaveCutShortException } from "../exceptions/save-cut-short.exception.ts";
import { SaveFailedException } from "../exceptions/save-failed.exception.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FileBytes } from "./file-bytes.ts";
import type { FileCopier } from "./file-copier.ts";
import { FilePresence } from "./file-presence.ts";
import { UnfinishedSave } from "./unfinished-save.ts";

// Writes a file's new content so that the file holds its old content or the new one, whole, whatever fails.
export class WholeFileWriter {
  private readonly copier: FileCopier;

  public constructor(copier: FileCopier) {
    this.copier = copier;
  }

  // The handle is open for reading and writing on the target, whose state was read before its current content was. `compare` is done right before the file changes,
  // with only the check of the file itself after it, and refuses the save when it fails.
  public async writeAsync(folders: RepositoryFolders, handle: FileHandle, target: string, read: BigIntStats, current: Buffer, next: Buffer,
    compare: () => Promise<void> = () => Promise.resolve()): Promise<void> {
    // A move would part a file from its other hard links, so one that has any is written in place.
    const seen = read.nlink === 1n ? await this.replaceAsync(folders, target, read, current, next, compare) : read;
    if (Object.isNull(seen))
      return;
    const kept = await UnfinishedSave.keepAsync(this.copier, folders, target, current, next);
    try {
      await compare();
      // The file keeps its mode, so one that is another than when it was last looked at is someone else's change too.
      if ((await WholeFileWriter.requireUnchangedAsync(target, seen, current)).mode !== seen.mode)
        throw new FileChangedException();
    } catch (error) {
      await kept.removeAsync();
      throw error;
    }
    await WholeFileWriter.overwriteAsync(handle, kept, current, next);
    await kept.removeAsync();
  }

  // Null once it is done, or the file as it was last seen when the system can't make a copy that keeps what the file has, or can't put it in the file's place, as from a git folder on another disk.
  // The copy is made in the git folder, where nobody commits it and the next run finds it when the app ends before the save does.
  // A full disk, or a copy that can't be filled whole, refuses the save here, while the file is untouched.
  private async replaceAsync(folders: RepositoryFolders, target: string, read: BigIntStats, current: Buffer, next: Buffer,
    compare: () => Promise<void>): Promise<BigIntStats | null> {
    const folder = path.join(folders.gitFolder, UnfinishedSave.nameOf(Resources.saveCopyPrefix));
    const copy = path.join(folder, path.basename(target));
    try {
      if (!await this.copier.copyAsync(target, copy) || !await WholeFileWriter.fillAsync(copy, read, next))
        return read;
      await compare();
      // The copy has the mode and the one link the file had when it was read, so a file that got others since is written in place, which keeps them.
      const now = await WholeFileWriter.requireUnchangedAsync(target, read, current);
      if (!WholeFileWriter.hasSameMetadata(now, read))
        return now;
      await rename(copy, target);
      return null;
    } catch (error) {
      if (FilePresence.isDiskFull(error))
        throw new SaveFailedException(error);
      if (!FilePresence.isUnreadable(error))
        throw error;
      return read;
    } finally {
      await this.copier.removeAsync(folder);
    }
  }

  // False when the copy has another owner, group or mode than the file.
  private static async fillAsync(copy: string, read: BigIntStats, next: Buffer): Promise<boolean> {
    const handle = await open(copy, constants.O_RDWR | constants.O_NOFOLLOW);
    try {
      const { uid, gid, mode } = await handle.stat({ bigint: true });
      if (uid !== read.uid || gid !== read.gid || mode !== read.mode)
        return false;
      await WholeFileWriter.fillWholeAsync(handle, next);
      return true;
    } finally {
      await handle.close();
    }
  }

  private static async fillWholeAsync(copy: FileHandle, next: Buffer): Promise<void> {
    try {
      await FileBytes.writeAsync(copy, next);
    } catch (error) {
      throw new SaveFailedException(error);
    }
  }

  private static hasSameMetadata(now: BigIntStats, read: BigIntStats): boolean {
    return now.ctimeNs === read.ctimeNs && now.mode === read.mode && now.nlink === read.nlink;
  }

  // Its bytes are compared too, since a program can write others of the same length and put the file's time back.
  private static async requireUnchangedAsync(target: string, read: BigIntStats, current: Buffer): Promise<BigIntStats> {
    const statAsync = async (): Promise<BigIntStats> => {
      const now = await lstat(target, { bigint: true }).catch(() => null);
      if (Object.isNull(now) || !now.isFile() || now.dev !== read.dev || now.ino !== read.ino || now.size !== read.size || now.mtimeNs !== read.mtimeNs)
        throw new FileChangedException();
      return now;
    };
    // What is no file any more may never end a read, as a pipe, so it is looked at before too.
    await statAsync();
    const bytes = await readFile(target).catch(() => null);
    if (bytes?.equals(current) !== true)
      throw new FileChangedException();
    return await statAsync();
  }

  private static async overwriteAsync(handle: FileHandle, kept: UnfinishedSave, current: Buffer, next: Buffer): Promise<void> {
    try {
      await FileBytes.writeAsync(handle, next);
    } catch (error) {
      try {
        await FileBytes.writeAsync(handle, current);
      } catch {
        throw new SaveCutShortException(kept.file, error);
      }
      await kept.removeAsync();
      throw new SaveFailedException(error);
    }
  }
}
