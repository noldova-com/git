/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { BigIntStats } from "node:fs";
import { lstat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { GitStatus, StatusEntry } from "@noldova/git.protocol";

import { GitPath } from "../models/git-path.ts";
import { LimitedMap } from "../models/limited-map.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// What the file system said of each path of a status as it was read: its size, times and mode, or that nothing was there. A write that waits after its status
// tells by them whether a path changed since.
export class StatusMarks {
  private static readonly KEPT: WeakMap<GitStatus, StatusMarks> = new WeakMap();
  private readonly marks: ReadonlyMap<string, string>;

  private constructor(marks: ReadonlyMap<string, string>) {
    this.marks = marks;
  }

  // Every path's mark, in the entries' order.
  public get values(): Iterable<string> {
    return this.marks.values();
  }

  public static async readAsync(top: string, entries: readonly StatusEntry[]): Promise<StatusMarks> {
    const root = Buffer.from(Resources.formatFolderPrefix(top, path.sep));
    const marks = await LimitedMap.mapAsync(entries, Resources.filesReadAtOnce,
      async t => [GitPath.keyOf(t.path, t.pathBytes), await StatusMarks.ofAsync(Buffer.concat([root, GitPath.toBytes(t.path, t.pathBytes)]))] as const);

    return new StatusMarks(new Map(marks));
  }

  // The marks kept for the status, or none, so every path counts as changed.
  public static of(status: GitStatus): StatusMarks {
    return StatusMarks.KEPT.get(status) ?? new StatusMarks(new Map());
  }

  public static async ofAsync(file: Buffer): Promise<string> {
    return StatusMarks.markOf(await StatusMarks.statAsync(file));
  }

  public keepFor(status: GitStatus): GitStatus {
    StatusMarks.KEPT.set(status, this);
    return status;
  }

  // Whether a new file holds something else than it did then. A path that holds nothing now has nothing left to lose.
  public async hasChangedAsync(top: string, file: string): Promise<boolean> {
    return this.differs(file, await StatusMarks.statAsync(Buffer.from(path.join(top, file))));
  }

  // The same for a file to put back, where a folder is `WorktreeRoom`'s to judge: one that new files just left is empty and has another time.
  public async hasChangedFileAsync(top: string, file: string): Promise<boolean> {
    const stats = await StatusMarks.statAsync(Buffer.from(path.join(top, file)));
    return stats?.isDirectory() !== true && this.differs(file, stats);
  }

  private differs(file: string, stats: BigIntStats | null): boolean {
    return !Object.isNull(stats) && StatusMarks.markOf(stats) !== this.marks.get(file);
  }

  private static markOf(stats: BigIntStats | null): string {
    return Object.isNull(stats) ? Resources.missingFingerprint : Resources.formatFingerprint(stats.size, stats.mtimeNs, stats.ctimeNs, stats.mode);
  }

  private static async statAsync(file: Buffer): Promise<BigIntStats | null> {
    try {
      return await lstat(file, { bigint: true });
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
