/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";

import "@noldova/context.core";

import { RepositoryMovedException } from "../exceptions/repository-moved.exception.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// Names a repository by its folders themselves, their device and file numbers, and not only by their paths, so that neither a repository put in its place nor the one
// around it is taken for it.
export class RepositoryIdentity {
  public static async ofAsync(folders: RepositoryFolders): Promise<string> {
    try {
      const entries = await Promise.all([folders.top, folders.gitFolder, folders.commonGitFolder].map(async t => {
        const { dev, ino } = await stat(t, { bigint: true });
        return [t, String(dev), String(ino)];
      }));
      return createHash(Resources.digestAlgorithm).update(JSON.stringify(entries)).digest(Resources.hexEncoding);
    } catch (error) {
      if (FilePresence.isGone(error))
        throw new RepositoryMovedException(folders.top);
      throw error;
    }
  }

  public static async requireAsync(folders: RepositoryFolders, repository: string | null): Promise<void> {
    if (!Object.isNull(repository) && await RepositoryIdentity.ofAsync(folders) !== repository)
      throw new RepositoryMovedException(folders.top);
  }
}
