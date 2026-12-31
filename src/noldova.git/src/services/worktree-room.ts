/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { Dirent, Stats } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { LimitedMap } from "../models/limited-map.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// The room for files git puts back in the working folder. Where a folder took a file's place, or a file or a link the place of a folder above it, git removes it
// with all it holds, ignored files too, and says nothing.
export class WorktreeRoom {
  private readonly top: string;
  private readonly leaving: ReadonlySet<string>;
  private readonly above: Map<string, Promise<Stats | null>> = new Map();

  // The paths leaving are removed before anything is put back, so they are in nothing's way.
  public constructor(top: string, leaving: ReadonlySet<string>) {
    this.top = top;
    this.leaving = leaving;
  }

  // What stands in each path's place, by path, for the paths that have no room.
  public async blockedAsync(paths: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const blockers = await LimitedMap.mapAsync(paths, Resources.filesReadAtOnce, async t => [t, await this.blockerAsync(t)] as const);
    const blocked = new Map<string, string>();
    for (const [file, blocker] of blockers)
      if (!Object.isNull(blocker))
        blocked.set(file, blocker);
    return blocked;
  }

  private async blockerAsync(file: string): Promise<string | null> {
    for (let end = file.indexOf(Resources.posixSeparator); end >= 0; end = file.indexOf(Resources.posixSeparator, end + 1)) {
      const folder = file.slice(0, end);
      const entry = await this.aboveAsync(folder);
      if (Object.isNull(entry))
        return null;
      if (!entry.isDirectory())
        return this.leaving.has(folder) ? null : folder;
    }
    const entry = await FilePresence.entryAsync(path.join(this.top, file));
    return entry?.isDirectory() === true ? await this.keptInAsync(file) : null;
  }

  private aboveAsync(folder: string): Promise<Stats | null> {
    const known = this.above.get(folder) ?? FilePresence.entryAsync(path.join(this.top, folder));
    this.above.set(folder, known);
    return known;
  }

  // The first file or link in the folder that isn't leaving, the folder itself when it can't be read, or null when it holds none. A name that isn't UTF-8 reads as
  // another, so it never counts as leaving.
  private async keptInAsync(folder: string): Promise<string | null> {
    const entries = await WorktreeRoom.listAsync(path.join(this.top, folder));
    if (Object.isNull(entries))
      return folder;
    for (const entry of entries) {
      const file = `${folder}${Resources.posixSeparator}${entry.name}`;
      const kept = entry.isDirectory() ? await this.keptInAsync(file)
        : this.leaving.has(file) && !file.includes(Resources.replacementCharacter) ? null : file;
      if (!Object.isNull(kept))
        return kept;
    }
    return null;
  }

  // A folder that can't be listed, whatever the reason, may hold anything, so it stays in the way.
  private static async listAsync(folder: string): Promise<readonly Dirent[] | null> {
    try {
      return await readdir(folder, { withFileTypes: true });
    } catch {
      return null;
    }
  }
}
