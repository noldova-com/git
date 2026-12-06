/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { FileInGitFolderException } from "../exceptions/file-in-git-folder.exception.ts";
import { FileOutsideRepositoryException } from "../exceptions/file-outside-repository.exception.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";

export class WorktreeFile {
  public static async targetAsync(folders: RepositoryFolders, file: string): Promise<string> {
    const target = path.join(folders.top, file);
    const [folder, root, gitFolder, commonGitFolder] = await Promise.all([realpath(path.dirname(target)), realpath(folders.top),
      realpath(folders.gitFolder), realpath(folders.commonGitFolder)]);
    const real = path.join(folder, path.basename(target));
    if (!WorktreeFile.isInside(root, real))
      throw new FileOutsideRepositoryException();
    const first = path.relative(root, real).split(path.sep)[0] ?? "";
    if (first.toLowerCase() === Resources.dotGitName || WorktreeFile.isInside(gitFolder, real) || WorktreeFile.isInside(commonGitFolder, real))
      throw new FileInGitFolderException();
    return real;
  }

  public static async writeTextAsync(folders: RepositoryFolders, file: string, text: string): Promise<void> {
    await writeFile(await WorktreeFile.targetAsync(folders, file), text, Resources.utf8Encoding);
  }

  private static isInside(folder: string, file: string): boolean {
    const relative = path.relative(folder, file);
    return relative.split(path.sep)[0] !== Resources.parentFolder && !path.isAbsolute(relative);
  }
}
