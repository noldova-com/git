/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { type BigIntStats, lstatSync } from "node:fs";
import { lstat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { GitStatus, StatusEntry } from "@noldova/git.protocol";

import { GitPath } from "../models/git-path.ts";
import { LimitedMap } from "../models/limited-map.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// What the file system said of each path of a status as it was read: its size, times and mode, or that nothing was there; and the version the index held of each
// file changed in the working folder, with the commit each submodule was at. A write that waits after its status tells by them whether a path changed since.
export class StatusMarks {
  private static readonly KEPT: WeakMap<GitStatus, StatusMarks> = new WeakMap();
  private readonly marks: ReadonlyMap<string, string>;
  private readonly versions: ReadonlyMap<string, string | null>;
  private readonly heads: ReadonlyMap<string, string>;

  private constructor(marks: ReadonlyMap<string, string>, versions: ReadonlyMap<string, string | null>, heads: ReadonlyMap<string, string> = new Map()) {
    this.marks = marks;
    this.versions = versions;
    this.heads = heads;
  }

  // Every path's mark, in the entries' order.
  public get values(): Iterable<string> {
    return this.marks.values();
  }

  public static async readAsync(top: string, entries: readonly StatusEntry[], versions: ReadonlyMap<string, string | null> = new Map()): Promise<StatusMarks> {
    const marks = await LimitedMap.mapAsync(entries, Resources.filesReadAtOnce,
      async t => [GitPath.keyOf(t.path, t.pathBytes), await StatusMarks.ofAsync(new GitPath(t.path, t.pathBytes).fileIn(top))] as const);

    return new StatusMarks(new Map(marks), versions);
  }

  // The marks kept for the status, or none, so every path counts as changed.
  public static of(status: GitStatus): StatusMarks {
    return StatusMarks.KEPT.get(status) ?? new StatusMarks(new Map(), new Map());
  }

  public static async ofAsync(file: string | Buffer): Promise<string> {
    return StatusMarks.markOf(await StatusMarks.statAsync(file));
  }

  // Whether something stands again at the path of a file that was deleted, where a folder is `WorktreeRoom`'s to judge: one that new files just left is empty.
  public static async hasComeBackAsync(top: string, file: string | GitPath): Promise<boolean> {
    const stats = await StatusMarks.statAsync(Object.isString(file) ? path.join(top, file) : file.fileIn(top));
    return !Object.isNull(stats) && !stats.isDirectory();
  }

  public withHeads(heads: ReadonlyMap<string, string>): StatusMarks {
    return new StatusMarks(this.marks, this.versions, heads);
  }

  public keepFor(status: GitStatus): GitStatus {
    StatusMarks.KEPT.set(status, this);
    return status;
  }

  // Whether the path holds something else than it did then, nothing included.
  public async hasChangedAsync(top: string, file: string | GitPath): Promise<boolean> {
    const named = Object.isString(file) ? new GitPath(file, undefined) : file;
    return await StatusMarks.ofAsync(named.fileIn(top)) !== this.marks.get(GitPath.keyOf(named.text, named.bytes));
  }

  // Of the paths, the submodules the status listed.
  public submodulesIn(paths: readonly GitPath[]): readonly string[] {
    return paths.map(t => t.text).filter(t => this.heads.has(t));
  }

  // Whether the submodule's folder was at another commit then, or git can't tell, then or now.
  public hasOtherHead(submodule: string, head: string | undefined): boolean {
    return head !== this.heads.get(submodule) || head?.startsWith(Resources.readHeadPrefix) !== true;
  }

  // The same at once, for a write that lets nothing happen between the look and itself.
  public hasChangedNow(top: string, file: string): boolean {
    return StatusMarks.markOf(lstatSync(path.join(top, file), { bigint: true, throwIfNoEntry: false }) ?? null) !== this.marks.get(file);
  }

  // Whether the version of the file the index holds now, or none, is another than then.
  public hasOtherVersion(file: string, version: string | null | undefined): boolean {
    return version !== this.versions.get(file);
  }

  private static markOf(stats: BigIntStats | null): string {
    return Object.isNull(stats) ? Resources.missingFingerprint : Resources.formatFingerprint(stats.size, stats.mtimeNs, stats.ctimeNs, stats.mode);
  }

  private static async statAsync(file: string | Buffer): Promise<BigIntStats | null> {
    try {
      return await lstat(file, { bigint: true });
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
