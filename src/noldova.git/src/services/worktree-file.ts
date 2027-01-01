/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { realpath } from "node:fs/promises";
import path from "node:path";

import { FileInGitFolderException } from "../exceptions/file-in-git-folder.exception.ts";
import { FileNotSavableException } from "../exceptions/file-not-savable.exception.ts";
import { FileOutsideRepositoryException } from "../exceptions/file-outside-repository.exception.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";

export class WorktreeFile {
  public static async targetAsync(folders: RepositoryFolders, file: string): Promise<string> {
    if (Resources.streamNames[process.platform].test(file))
      throw new FileNotSavableException();
    const target = path.join(folders.top, file);
    const [folder, root, gitFolder, commonGitFolder] = await Promise.all([realpath(path.dirname(target)), realpath(folders.top),
      realpath(folders.gitFolder), realpath(folders.commonGitFolder)]);
    const real = path.join(folder, path.basename(target));
    const gitFolders: readonly string[] = [gitFolder, commonGitFolder];
    WorktreeFile.check(root, gitFolders, real);
    WorktreeFile.check(root, gitFolders, await WorktreeFile.finalAsync(real));
    return real;
  }

  // Where a text for the file is written, once every check of the place is done.
  public static async textTargetAsync(folders: RepositoryFolders, databases: AppDatabases, file: string): Promise<string> {
    const target = await WorktreeFile.targetAsync(folders, file);
    if (await databases.includesAsync(target))
      throw new FileNotSavableException(Resources.databaseNotSavable);
    return target;
  }

  private static check(root: string, gitFolders: readonly string[], file: string): void {
    if (!WorktreeFile.isInside(root, file))
      throw new FileOutsideRepositoryException();
    if (path.relative(root, file).toLowerCase().split(path.sep).includes(Resources.dotGitName) || gitFolders.some(t => WorktreeFile.isInside(t, file)))
      throw new FileInGitFolderException();
  }

  private static async finalAsync(file: string): Promise<string> {
    try {
      return await realpath(file);
    } catch {
      return file;
    }
  }

  private static isInside(folder: string, file: string): boolean {
    const relative = path.relative(folder, file);
    return relative.split(path.sep)[0] !== Resources.parentFolder && !path.isAbsolute(relative);
  }
}
