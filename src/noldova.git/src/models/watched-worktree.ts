/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { WatchStart } from "../enums/watch-start.ts";
import type { FolderTreeWatch } from "../services/folder-tree-watch.ts";
import type { RepositoryFolders } from "./repository-folders.ts";
import type { SeenStatus } from "./seen-status.ts";

export class WatchedWorktree {
  public readonly key: string;
  public readonly worktree: string;
  public readonly folders: RepositoryFolders;
  public readonly watchers: Disposable[] = [];
  public readonly stop: AbortController = new AbortController();
  public poll: AbortController | null = null;
  public fingerprint: string | null = null;
  public isScheduled: boolean = false;
  public writing: number = 0;
  public generation: number = 0;
  public noticed: number = 0;
  public seen: SeenStatus | null = null;
  // The status the last changed event was sent for, or the first one read after the event of a write, and when, for the reads that event starts.
  public told: SeenStatus | null = null;
  // Whether the last changed event has its status; the event of a write is sent before one is read.
  public isTold: boolean = true;
  // The last status a view read or was told to read, for the read of its line counts.
  public read: SeenStatus | null = null;
  // The reads a person waits for that still run.
  public readonly reads: Set<PromiseWithResolvers<void>> = new Set();
  // When a check was last asked for that no noticed change stands for, as a poll's.
  public askedAt: number = 0;
  public restsUntil: number = 0;
  // How long the last status of it took, a check's or a view's.
  public took: number = 0;
  // The index git refreshed a copy of last, or couldn't, and how long the first status that ended after it took, 0 until there is one.
  public refreshedIndex: string | null = null;
  public tookRefreshed: number = 0;
  // Whether a refresh of the index runs or waits while the checks are stopped.
  public isRefreshingStopped: boolean = false;
  public pause: AbortController | null = null;
  public isStopped: boolean = false;
  // Whether the views were told that git took too long, and not since that a read ended in time.
  public isOldShown: boolean = false;
  public start: WatchStart | null = null;
  public isWatchLost: boolean = false;
  public checking: number = 0;
  public isRefreshing: boolean = false;
  public isPolledAlways: boolean = false;
  public isTreeWatched: boolean = false;
  public folderTree: FolderTreeWatch | null = null;
  public readonly changed: Set<string> = new Set();
  public readonly syncs: Map<string, () => void> = new Map();
  public treeQuiet: NodeJS.Timeout | null = null;
  public treeLongest: NodeJS.Timeout | null = null;
  public running: Promise<void> = Promise.resolve();
  public started: Promise<WatchStart> = Promise.resolve(WatchStart.Stopped);

  public constructor(key: string, worktree: string, folders: RepositoryFolders) {
    this.key = key;
    this.worktree = worktree;
    this.folders = folders;
  }
}
