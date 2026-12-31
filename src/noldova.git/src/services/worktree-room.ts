/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { Stats } from "node:fs";
import { readdir } from "node:fs/promises";

import "@noldova/context.core";

import { GitPath } from "../models/git-path.ts";
import { LimitedMap } from "../models/limited-map.ts";
import { NameMatching } from "../models/name-matching.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// The room for files git puts back in the working folder. Where a folder took a file's place, or a file or a link the place of a folder above it, git removes it
// with all it holds, ignored files too, and says nothing. Every name is compared by its bytes, since two that aren't UTF-8 can read the same.
export class WorktreeRoom {
  private static readonly FOLDED: NameMatching = new NameMatching(true, true);
  private readonly top: string;
  private readonly leaving: ReadonlyMap<string, GitPath>;
  private readonly above: Map<string, Promise<Stats | null>> = new Map();
  private folded: ReadonlyMap<string, GitPath> | null = null;

  // The paths leaving are removed before anything is put back, so they are in nothing's way.
  public constructor(top: string, leaving: readonly GitPath[]) {
    this.top = top;
    this.leaving = new Map(leaving.map(t => [t.raw, t]));
  }

  // What stands in each path's place, by path, for the paths that have no room. A path among the absent is no file the caller knows of, so a file there is in its way too.
  public async blockedAsync(paths: readonly GitPath[], absent: ReadonlySet<GitPath> = new Set()): Promise<ReadonlyMap<GitPath, string>> {
    const blockers = await LimitedMap.mapAsync(paths, Resources.filesReadAtOnce, async t => [t, await this.blockerAsync(t, absent.has(t))] as const);
    const blocked = new Map<GitPath, string>();
    for (const [file, blocker] of blockers)
      if (!Object.isNull(blocker))
        blocked.set(file, blocker);
    return blocked;
  }

  private async blockerAsync(file: GitPath, isAbsent: boolean): Promise<string | null> {
    const raw = file.raw;
    for (let end = raw.indexOf(Resources.posixSeparator); end >= 0; end = raw.indexOf(Resources.posixSeparator, end + 1)) {
      const folder = raw.slice(0, end);
      const entry = await this.aboveAsync(folder);
      if (Object.isNull(entry))
        return null;
      if (!entry.isDirectory())
        return this.leaving.has(folder) ? null : GitPath.fromRaw(folder).text;
    }
    const entry = await FilePresence.entryAsync(file.fileIn(this.top));
    if (entry?.isDirectory() === true)
      return await this.keptInAsync(raw);
    return isAbsent && !Object.isNull(entry) && !this.leaving.has(raw) ? await this.nameOfAsync(file, entry) : null;
  }

  private aboveAsync(folder: string): Promise<Stats | null> {
    const known = this.above.get(folder) ?? FilePresence.entryAsync(GitPath.fromRaw(folder).fileIn(this.top));
    this.above.set(folder, known);
    return known;
  }

  // The name of the file found at the path: a file system that ignores case also finds one there that leaves under another spelling. Git doesn't tell the two are
  // one file, so it is in the way too.
  private async nameOfAsync(file: GitPath, entry: Stats): Promise<string> {
    this.folded ??= new Map([...this.leaving.values()].map(t => [WorktreeRoom.FOLDED.keyOf(t.text), t]));
    const other = this.folded.get(WorktreeRoom.FOLDED.keyOf(file.text));
    const found = Object.isUndefined(other) ? null : await FilePresence.entryAsync(other.fileIn(this.top));
    return !Object.isUndefined(other) && found?.ino === entry.ino && found.dev === entry.dev ? other.text : file.text;
  }

  // The first file or link in the folder that isn't leaving, the folder itself when it can't be read, or null when it holds none.
  private async keptInAsync(folder: string): Promise<string | null> {
    const entries = await this.listAsync(folder);
    if (Object.isNull(entries))
      return GitPath.fromRaw(folder).text;
    for (const [name, isFolder] of entries) {
      const file = `${folder}${Resources.posixSeparator}${name}`;
      const kept = isFolder ? await this.keptInAsync(file) : this.leaving.has(file) ? null : GitPath.fromRaw(file).text;
      if (!Object.isNull(kept))
        return kept;
    }
    return null;
  }

  // Each name in the folder, and whether it is a folder. One that can't be listed, whatever the reason, may hold anything, so it stays in the way.
  private async listAsync(folder: string): Promise<readonly (readonly [string, boolean])[] | null> {
    try {
      const entries = await readdir(GitPath.fromRaw(folder).fileIn(this.top), { withFileTypes: true, encoding: Resources.bufferEncoding });
      return entries.map(t => [t.name.toString(Resources.latin1Encoding), t.isDirectory()] as const);
    } catch {
      return null;
    }
  }
}
