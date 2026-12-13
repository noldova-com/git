/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FSWatcher } from "node:fs";

import { WatchStart } from "../enums/watch-start.ts";
import type { FolderTreeWatch } from "../services/folder-tree-watch.ts";
import type { RepositoryFolders } from "./repository-folders.ts";
import type { SeenStatus } from "./seen-status.ts";

export class WatchedWorktree {
  public readonly key: string;
  public readonly worktree: string;
  public readonly folders: RepositoryFolders;
  public readonly watchers: FSWatcher[] = [];
  public readonly stop: AbortController = new AbortController();
  public poll: AbortController | null = null;
  public fingerprint: string | null = null;
  public isScheduled: boolean = false;
  public writing: number = 0;
  public generation: number = 0;
  public noticed: number = 0;
  public seen: SeenStatus | null = null;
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
