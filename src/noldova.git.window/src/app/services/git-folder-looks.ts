/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitRepositoryScan } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";
import { GitFolderLook } from "../models/git-folder-look.ts";
import { GitRepositoryScans } from "./git-repository-scans.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";

export class GitFolderLooks {
  private static readonly looks: Map<string, GitFolderLook> = new Map();

  public static join(
    folder: string, client: GitRuntimeClient, offer: (folder: string, scan: GitRepositoryScan) => void, report: (error: unknown) => void, looksBelow: boolean
  ): GitFolderLook {
    let look: GitFolderLook | undefined = GitFolderLooks.looks.get(folder);
    if (Object.isUndefined(look)) {
      look = new GitFolderLook(folder);
      GitFolderLooks.looks.set(folder, look);
      if (looksBelow)
        void GitFolderLooks.lookAsync(look, client, report);
      else
        look.text.set(Resources.formatNotInside(folder));
    }
    look.offers.add(offer);
    return look;
  }

  public static leave(look: GitFolderLook, offer: (folder: string, scan: GitRepositoryScan) => void): void {
    look.offers.delete(offer);
    if (look.offers.size === 0)
      GitFolderLooks.looks.delete(look.folder);
  }

  public static async offerKeptAsync(look: GitFolderLook, scan: GitRepositoryScan, client: GitRuntimeClient, offer: (folder: string, scan: GitRepositoryScan) => void): Promise<void> {
    if (look.checking())
      return;
    look.checking.set(true);
    const present: boolean[] = [];
    for (let start = 0; start < scan.repositories.length; start += Resources.keptCheckLimit)
      present.push(...await Promise.all(scan.repositories.slice(start, start + Resources.keptCheckLimit).map(async folder =>
        await client.branchesAsync(folder).then(() => true, (error: unknown) => !GitRuntimeClient.isNotRepository(error)))));
    look.checking.set(false);
    const kept: GitRepositoryScan = new GitRepositoryScan(scan.end, scan.repositories.filter((_, index) => present[index] === true));
    look.scan.set(kept);
    look.text.set(GitRepositoryScans.belowTextOf(look.folder, kept));
    if (kept.repositories.length > 0 && look.offers.has(offer))
      offer(look.folder, kept);
  }

  public static async initAsync(look: GitFolderLook, client: GitRuntimeClient): Promise<boolean> {
    if (look.initializing())
      return false;
    look.initializing.set(true);
    try {
      await client.initAsync(look.folder);
    }
    finally {
      look.initializing.set(false);
    }
    return true;
  }

  private static async lookAsync(look: GitFolderLook, client: GitRuntimeClient, report: (error: unknown) => void): Promise<void> {
    let scan: GitRepositoryScan;
    try {
      scan = await client.scanRepositoriesAsync(look.folder);
    }
    catch (error) {
      report(error);
      look.text.set(Resources.formatScanFailedBelow(look.folder));
      return;
    }
    look.text.set(GitRepositoryScans.belowTextOf(look.folder, scan));
    look.scan.set(scan);
    const offer: ((folder: string, scan: GitRepositoryScan) => void) | undefined = [...look.offers].at(-1);
    if (GitRepositoryScans.holdsBelow(scan) && !Object.isUndefined(offer))
      offer(look.folder, scan);
  }
}
