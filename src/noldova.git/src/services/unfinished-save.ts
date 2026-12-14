/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomUUID } from "node:crypto";
import { mkdir, open, realpath, rm } from "node:fs/promises";
import path from "node:path";

import { SaveFailedException } from "../exceptions/save-failed.exception.ts";
import { ContentMark } from "../models/content-mark.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FileBytes } from "./file-bytes.ts";
import type { FileCopier } from "./file-copier.ts";
import { FilePresence } from "./file-presence.ts";

// A file's old content, kept in the git folder while the file is written in place, so it can be found when the app ends before the write does.
export class UnfinishedSave {
  // Marks the saves of this run of the app, which say themselves when they fail.
  public static readonly session: string = UnfinishedSave.randomMark();

  private readonly folder: string;
  // The kept content, under the path the file has in the repository. Null when the git folder takes none, so only the caller's memory holds it.
  public readonly file: string | null;

  private constructor(folder: string, file: string | null) {
    this.folder = folder;
    this.file = file;
  }

  // The folder's name starts with a mark of the new content and one of the old, which tell a save that was cut short from one that never started or
  // only wasn't tidied up. Where the person can't write to the git folder, or others could read what is kept there, nothing is kept and the file can still
  // be saved. A full disk, which can cut the save itself short, refuses it.
  public static async keepAsync(copier: FileCopier, folders: RepositoryFolders, target: string, current: Buffer, next: Buffer): Promise<UnfinishedSave> {
    const name = UnfinishedSave.nameOf(Resources.unfinishedSavePrefix, ContentMark.ofBytes(next), ContentMark.ofBytes(current));
    const folder = path.join(folders.gitFolder, name);
    const file = path.join(folder, path.relative(await realpath(folders.top), target));
    const unkept = new UnfinishedSave(folder, null);
    try {
      if (!await copier.makePrivateFolderAsync(folder)) {
        await unkept.removeAsync();
        return unkept;
      }
      await mkdir(path.dirname(file), { recursive: true, mode: Resources.privateFolderMode });
      const handle = await open(file, Resources.newFileFlags, Resources.privateFileMode);
      try {
        await FileBytes.writeAsync(handle, current);
      } finally {
        await handle.close();
      }
      return new UnfinishedSave(folder, file);
    } catch (error) {
      await unkept.removeAsync();
      if (FilePresence.isUnwritable(error))
        return unkept;
      throw new SaveFailedException(error);
    }
  }

  // A name no other save has, with the process it's made in, for a save's own folder in the git folder. Each is private, so none is shared by the people
  // of a shared repository.
  public static nameOf(prefix: string, ...marks: readonly string[]): string {
    return `${prefix}${[...marks, String(process.pid), UnfinishedSave.session, UnfinishedSave.randomMark()].join(Resources.markSeparator)}`;
  }

  private static randomMark(): string {
    return randomUUID().slice(0, Resources.randomMarkLength);
  }

  // Content that can't be removed stays, and doesn't fail the save it was kept for.
  public async removeAsync(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
