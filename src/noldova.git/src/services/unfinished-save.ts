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
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { ContentMark } from "../models/content-mark.ts";
import { FileBytes } from "./file-bytes.ts";

// A file's old content, kept in the git folder while the file is written in place, so it can be found when the app ends before the write does.
export class UnfinishedSave {
  // Marks the saves of this run of the app, which say themselves when they fail.
  public static readonly session: string = UnfinishedSave.randomMark();

  private readonly folder: string;
  // The kept content, under the path the file has in the repository.
  public readonly file: string;

  private constructor(folder: string, file: string) {
    this.folder = folder;
    this.file = file;
  }

  // The folder's name starts with a mark of the new content and one of the old, which tell a save that was cut short from one that never started or
  // only wasn't tidied up.
  public static async keepAsync(folders: RepositoryFolders, target: string, current: Buffer, next: Buffer): Promise<UnfinishedSave> {
    const name = UnfinishedSave.nameOf(Resources.unfinishedSavePrefix, ContentMark.ofBytes(next), ContentMark.ofBytes(current));
    const folder = path.join(folders.gitFolder, name);
    const save = new UnfinishedSave(folder, path.join(folder, path.relative(await realpath(folders.top), target)));
    try {
      await mkdir(path.dirname(save.file), { recursive: true, mode: Resources.privateFolderMode });
      const handle = await open(save.file, Resources.newFileFlags, Resources.privateFileMode);
      try {
        await FileBytes.writeAsync(handle, current);
      } finally {
        await handle.close();
      }
      return save;
    } catch (error) {
      await save.removeAsync();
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
