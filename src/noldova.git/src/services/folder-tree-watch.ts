/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type FSWatcher, watch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import type { IgnoredPaths } from "./ignored-paths.ts";

export class FolderTreeWatch {
  private readonly worktree: string;
  private readonly top: string;
  private readonly ignored: IgnoredPaths;
  private readonly onChange: (name: string | null) => void;
  private readonly onFailed: (error: unknown) => void;
  private readonly onRefused: (folder: string) => void;
  private readonly watchers: Map<string, FSWatcher> = new Map();
  private readonly skipped: Set<string> = new Set();
  private readonly refused: Set<string> = new Set();
  private readonly stop: AbortController = new AbortController();
  private walks: Promise<void> = Promise.resolve();

  public constructor(worktree: string, top: string, ignored: IgnoredPaths, onChange: (name: string | null) => void, onFailed: (error: unknown) => void, onRefused: (folder: string) => void) {
    this.worktree = worktree;
    this.top = top;
    this.ignored = ignored;
    this.onChange = onChange;
    this.onFailed = onFailed;
    this.onRefused = onRefused;
  }

  public async startAsync(): Promise<void> {
    try {
      await this.serially(() => this.addTreeAsync(""));
    } catch (error) {
      this.close();
      throw error;
    }
  }

  public recheck(): void {
    if (!this.stop.signal.aborted)
      this.follow(this.serially(() => this.recheckAsync()));
  }

  public close(): void {
    this.stop.abort();
    for (const watcher of this.watchers.values())
      watcher.close();
    this.watchers.clear();
    this.skipped.clear();
    this.refused.clear();
  }

  private async addTreeAsync(start: string): Promise<void> {
    let level = [start];
    while (level.length > 0) {
      if (this.watchers.size + level.length > Resources.treeFoldersLimit)
        throw new RangeError(Resources.formatTreeTooLarge(this.worktree, Resources.treeFoldersLimit));
      for (const folder of level)
        await this.addAsync(folder);
      const children = (await Promise.all(level.filter(t => this.watchers.has(t)).map(t => this.childrenAsync(t)))).flat();
      const ignored = await this.ignored.ignoredFoldersAsync(this.top, children, this.stop.signal);
      for (const folder of children.filter(t => ignored.has(t)))
        this.skipped.add(folder);
      level = children.filter(t => !ignored.has(t) && !this.watchers.has(t));
    }
  }

  private async childrenAsync(folder: string): Promise<string[]> {
    try {
      const entries = await readdir(path.join(this.worktree, folder), { withFileTypes: true });
      return entries.filter(t => t.isDirectory() && t.name !== Resources.dotGitName).map(t => FolderTreeWatch.join(folder, t.name));
    } catch (error) {
      if (FolderTreeWatch.isGone(error))
        return [];
      throw error;
    }
  }

  private async addAsync(folder: string): Promise<void> {
    this.stop.signal.throwIfAborted();
    this.skipped.delete(folder);
    let watcher: FSWatcher;
    try {
      watcher = watch(path.join(this.worktree, folder), { persistent: false }, (event, name) => this.note(folder, watcher, event, name));
    } catch (error) {
      if (FolderTreeWatch.isGone(error))
        return;
      if (folder === "" || !FolderTreeWatch.isRefused(error))
        throw error;
      this.skipped.add(folder);
      if (!this.refused.has(folder)) {
        this.refused.add(folder);
        this.onRefused(path.join(this.worktree, folder));
      }
      return;
    }
    watcher.on("error", (error: Error) => this.follow(this.loseAsync(folder, watcher, error)));
    this.watchers.set(folder, watcher);
    this.refused.delete(folder);
  }

  private note(folder: string, watcher: FSWatcher, event: string, name: string | null): void {
    if (this.stop.signal.aborted)
      return;
    if (!Object.isNull(name) && path.isAbsolute(name)) {
      if (this.watchers.get(folder) === watcher) {
        this.forget(folder);
        this.follow(this.serially(() => this.settleAsync(folder)));
      }
      return;
    }
    if (Object.isNull(name)) {
      this.onChange(null);
      return;
    }
    const changed = FolderTreeWatch.join(folder, name);
    this.onChange(changed);
    if (name === Resources.ignoreFileName)
      this.follow(this.serially(() => this.rewalkAsync()));
    else if (event === "rename" && name !== Resources.dotGitName)
      this.follow(this.serially(() => this.settleAsync(changed)));
  }

  private async settleAsync(changed: string): Promise<void> {
    let refused = false;
    const isFolder = await stat(path.join(this.worktree, changed)).then(t => t.isDirectory(), (error: unknown) => {
      if (FolderTreeWatch.isGone(error))
        return false;
      if (changed === "" || !FolderTreeWatch.isRefused(error))
        throw error;
      refused = true;
      return false;
    });
    if (!isFolder) {
      this.forget(changed);
      if (refused)
        this.skipped.add(changed);
      return;
    }
    if (this.watchers.has(changed))
      return;
    if (changed !== "" && (await this.ignored.ignoredFoldersAsync(this.top, [changed], this.stop.signal)).has(changed))
      this.skipped.add(changed);
    else
      await this.addTreeAsync(changed);
  }

  private async recheckAsync(): Promise<void> {
    for (const folder of [...this.skipped])
      if (!(await this.isFolderAsync(folder)))
        this.forget(folder);
    const skipped = [...this.skipped];
    if (skipped.length === 0)
      return;
    const ignored = await this.ignored.ignoredFoldersAsync(this.top, skipped, this.stop.signal);
    for (const folder of skipped.filter(t => !ignored.has(t)))
      await this.addTreeAsync(folder);
  }

  private async rewalkAsync(): Promise<void> {
    this.ignored.forget();
    for (const watcher of this.watchers.values())
      watcher.close();
    this.watchers.clear();
    this.skipped.clear();
    await this.addTreeAsync("");
  }

  private async loseAsync(folder: string, watcher: FSWatcher, error: Error): Promise<void> {
    watcher.close();
    if (this.watchers.get(folder) === watcher)
      this.watchers.delete(folder);
    if (await this.isThereAsync(folder))
      throw error;
    this.forget(folder);
  }

  private async isThereAsync(folder: string): Promise<boolean> {
    return await stat(path.join(this.worktree, folder)).then(() => true, () => false);
  }

  private async isFolderAsync(name: string): Promise<boolean> {
    return await stat(path.join(this.worktree, name)).then(t => t.isDirectory(), () => false);
  }

  private forget(gone: string): void {
    for (const [folder, watcher] of this.watchers)
      if (FolderTreeWatch.isIn(folder, gone)) {
        watcher.close();
        this.watchers.delete(folder);
      }
    for (const folder of [...this.skipped].filter(t => FolderTreeWatch.isIn(t, gone)))
      this.skipped.delete(folder);
    for (const folder of [...this.refused].filter(t => FolderTreeWatch.isIn(t, gone)))
      this.refused.delete(folder);
  }

  private serially(walk: () => Promise<void>): Promise<void> {
    const run = this.walks.then(walk);
    this.walks = run.catch(() => undefined);
    return run;
  }

  private follow(work: Promise<void>): void {
    work.catch((error: unknown) => {
      if (this.stop.signal.aborted)
        return;
      this.close();
      this.onFailed(error);
    });
  }

  private static isIn(folder: string, outer: string): boolean {
    return outer === "" || folder === outer || folder.startsWith(`${outer}/`);
  }

  private static join(folder: string, name: string): string {
    return folder === "" ? name : `${folder}/${name}`;
  }

  private static isRefused(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }

  private static isGone(error: unknown): boolean {
    return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
  }
}
