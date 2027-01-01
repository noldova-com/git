/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// Tells one moment of a merge, rebase, cherry-pick or revert in progress from every other, and from none: by what git keeps of it, such as its commit, its step and the
// steps left. What is absent counts as absent, while a file that can't be read fails, so an unknown state never passes for the one a write was chosen for.
export class OperationMark {
  public static async readAsync(gitFolder: string): Promise<string> {
    const heads = await Promise.all(Resources.operationHeads.map(t => OperationMark.fileAsync(path.join(gitFolder, t.file))));
    const folders = await Promise.all(Resources.operationFolders.map(t => OperationMark.folderAsync(path.join(gitFolder, t))));
    return createHash(Resources.digestAlgorithm).update(JSON.stringify([heads, folders])).digest(Resources.hexEncoding);
  }

  private static async folderAsync(folder: string): Promise<readonly (readonly [string, string | null])[] | null> {
    const names = await OperationMark.orNullAsync(() => readdir(folder, { withFileTypes: true }));
    return Object.isNull(names) ? null
      : await Promise.all(names.filter(t => t.isFile()).map(t => t.name).sort().map(async t => [t, await OperationMark.fileAsync(path.join(folder, t))] as const));
  }

  private static async fileAsync(file: string): Promise<string | null> {
    return await OperationMark.orNullAsync(() => readFile(file, Resources.latin1Encoding));
  }

  private static async orNullAsync<T>(readAsync: () => Promise<T>): Promise<T | null> {
    try {
      return await readAsync();
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
