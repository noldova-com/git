/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomUUID } from "node:crypto";
import { readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import timers from "node:timers";

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";
import type { GitStatus } from "@noldova/git.protocol";

import { TreeWatch } from "../enums/tree-watch.ts";
import { WatchStart } from "../enums/watch-start.ts";
import { ProgramTimedOutException } from "../exceptions/program-timed-out.exception.ts";
import { RunYieldedException } from "../exceptions/run-yielded.exception.ts";
import type { IClock } from "../interfaces/i-clock.ts";
import type { IFolderWatches } from "../interfaces/i-folder-watches.ts";
import type { HomeFolder } from "../models/home-folder.ts";
import { ReadMark } from "../models/read-mark.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { SeenStatus } from "../models/seen-status.ts";
import { WatchCookie } from "../models/watch-cookie.ts";
import { WatchedWorktree } from "../models/watched-worktree.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { FilePresence } from "./file-presence.ts";
import { FolderTreeWatch } from "./folder-tree-watch.ts";
import { IgnoredPaths } from "./ignored-paths.ts";
import { IndexCopies } from "./index-copies.ts";
import { IndexGitlinks } from "./index-gitlinks.ts";
import type { IndexRefresher } from "./index-refresher.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { StatusReader } from "./status.reader.ts";

export class ChangeMonitor {
  private readonly statuses: StatusReader;
  private readonly copies: IndexCopies;
  private readonly indexes: IndexRefresher;
  private readonly ignored: IgnoredPaths;
  private readonly gitlinks: IndexGitlinks;
  private readonly treeWatch: TreeWatch;
  private readonly home: HomeFolder;
  private readonly watches: IFolderWatches;
  private readonly log: IModuleLog;
  private readonly clock: IClock;
  private readonly onChanged: (key: string, sequence: number) => void;
  private readonly onStopped: (key: string) => void;
  private readonly worktrees: Map<string, WatchedWorktree> = new Map();
  private readonly running: Set<Promise<void>> = new Set();
  private readonly cookies: Set<string> = new Set();
  private sequence: number = 0;
  private isDisposed: boolean = false;

  public constructor(runner: ProgramRunner, databases: AppDatabases, indexes: IndexRefresher, log: IModuleLog, onChanged: (key: string, sequence: number) => void, treeWatch: TreeWatch,
    home: HomeFolder, watches: IFolderWatches, clock: IClock, onStopped: (key: string) => void) {
    this.statuses = new StatusReader(runner, databases);
    this.copies = runner.indexCopies;
    this.indexes = indexes;
    this.ignored = new IgnoredPaths(runner);
    this.gitlinks = new IndexGitlinks(runner);
    this.treeWatch = treeWatch;
    this.home = home;
    this.watches = watches;
    this.log = log;
    this.clock = clock;
    this.onChanged = onChanged;
    this.onStopped = onStopped;
  }

  public watch(key: string, worktree: string, folders: RepositoryFolders, isReftable: boolean = false): void {
    if (this.isDisposed)
      return;
    this.unwatch(key);
    const watched = new WatchedWorktree(key, worktree, folders);
    this.worktrees.set(key, watched);
    const cookies = [
      this.addWatcher(watched, folders.gitFolder, t => this.acceptsGitFile(watched, t), ""),
      isReftable
        ? this.addWatcher(watched, path.join(folders.commonGitFolder, Resources.reftableFolder), t => t === Resources.reftableListFile, undefined)
        : this.addWatcher(watched, path.join(folders.commonGitFolder, ...Resources.branchRefsFolder), t => !t.endsWith(Resources.lockExtension), Resources.lockExtension)
    ];
    this.addWatcher(watched, folders.commonGitFolder, t => t === Resources.packedRefsFile, undefined);
    if (this.home.asksForAccess(worktree))
      this.log.write(Resources.formatHomeNotChecked(worktree));
    else if (this.treeWatch !== TreeWatch.None && this.home.isWithin(worktree))
      this.log.write(Resources.formatHomeNotWatched(worktree));
    else if (this.treeWatch === TreeWatch.Whole)
      this.addTreeWatcher(watched);
    watched.started = this.startAsync(watched, cookies.filter(t => !Object.isUndefined(t)));
    this.track(watched.started.then(start => {
      watched.start = start;
    }, () => undefined));
  }

  public startedAsync(key: string): Promise<WatchStart> {
    return this.worktrees.get(key)?.started ?? Promise.resolve(WatchStart.Stopped);
  }

  public unwatch(key: string): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched))
      return;
    this.worktrees.delete(key);
    watched.stop.abort();
    for (const read of watched.reads)
      read.resolve();
    ChangeMonitor.endTreeWaits(watched);
    ChangeMonitor.stopFolderTree(watched);
    for (const watcher of watched.watchers)
      watcher[Symbol.dispose]();
    this.track(this.copies.removeAsync(watched.folders.gitFolder));
  }

  public setVisible(key: string, isVisible: boolean): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched))
      return;
    if (!Object.isNull(watched.poll)) {
      if (!isVisible) {
        watched.poll.abort();
        watched.poll = null;
        ChangeMonitor.stopFolderTree(watched);
      }
      return;
    }
    if (!isVisible)
      return;
    watched.poll = new AbortController();
    watched.isStopped = false;
    watched.restsUntil = 0;
    watched.pause?.abort();
    if (this.home.asksForAccess(watched.worktree))
      return;
    if (this.treeWatch === TreeWatch.Folders && !this.home.isWithin(watched.worktree))
      this.startFolderTree(watched);
    this.ask(watched);
    this.track(this.pollAsync(watched, AbortSignal.any([watched.poll.signal, watched.stop.signal]),
      () => watched.isTreeWatched ? Math.max(Resources.backstopPollMilliseconds, watched.took * Resources.backstopPollFactor) : Resources.changePollMilliseconds));
  }

  public notifyWriting(key: string): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched))
      return;
    watched.writing += 1;
    watched.generation += 1;
  }

  public notifyWritten(key: string): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched))
      return;
    watched.writing = Math.max(0, watched.writing - 1);
    watched.generation += 1;
    watched.fingerprint = null;
    watched.isStopped = false;
    watched.isOldShown = false;
    watched.isTold = false;
    this.onChanged(watched.key, ++this.sequence);
  }

  public generationOf(key: string): number {
    return this.worktrees.get(key)?.generation ?? 0;
  }

  public observe(key: string, generation: number, fingerprint: string): void {
    const watched = this.worktrees.get(key);
    if (!Object.isUndefined(watched) && watched.writing === 0 && watched.generation === generation && Object.isNull(watched.fingerprint))
      watched.fingerprint = fingerprint;
  }

  public markOf(key: string): ReadMark {
    const watched = this.worktrees.get(key);
    return new ReadMark(watched ?? null, watched?.generation ?? 0, watched?.noticed ?? 0, this.clock.now());
  }

  // Runs a read of a worktree's status that a person waits for. No check starts before it ends, as what it read, or that git took too long, may answer the check.
  public async readAsync<T>(key: string, read: () => Promise<T>): Promise<T> {
    const reads = this.worktrees.get(key)?.reads;
    const ended = Promise.withResolvers<void>();
    reads?.add(ended);
    try {
      return await read();
    } finally {
      reads?.delete(ended);
      ended.resolve();
    }
  }

  // Keeps a status read that began at the mark, when no write ran and the watch noticed nothing while it was read. The first one after git took too long is told, as the
  // views still show the status from before as old.
  public remember(key: string, mark: ReadMark, status: GitStatus): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched))
      return;
    watched.isStopped = false;
    this.rest(watched, mark, true);
    // A check has git refresh the index, and finds its answer in this read when nothing changed.
    if (watched.took >= Resources.slowStatusMilliseconds)
      this.schedule(watched);
    const read = new SeenStatus(status, mark, this.clock.now());
    if (ChangeMonitor.isStill(watched, mark))
      watched.seen = read;
    if (mark.watch !== watched || watched.writing > 0 || watched.generation !== mark.generation)
      return;
    watched.read = read;
    // The first read after a write answers the others its event starts, in each window that shows the worktree.
    if (!watched.isTold) {
      watched.told = read;
      watched.isTold = true;
    }
    if (watched.isOldShown)
      this.tell(watched, status, mark);
  }

  // Answers the status just read for a worktree in place of reading it again: the one the last changed event was sent for, for a second though more has changed since, as that
  // starts a check and an event of its own, or one that the watch of its files has noticed nothing since, for as long as reading it took.
  public recentOf(key: string): GitStatus | null {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched) || watched.writing > 0)
      return null;
    const { told, seen } = watched;
    if (watched.isTreeWatched && !Object.isNull(seen) && ChangeMonitor.isStill(watched, seen.mark) && this.isRecent(watched, seen, true))
      return seen.status;
    return !Object.isNull(told) && this.isRecent(watched, told, watched.isTreeWatched) ? told.status : null;
  }

  // Answers the status a view just showed, for the read of its line counts that follows it, also in a worktree whose files aren't watched: the counts belong to that status,
  // and what has changed since comes by a check of its own.
  public shownOf(key: string): GitStatus | null {
    const watched = this.worktrees.get(key);
    const read = watched?.read ?? null;
    return !Object.isUndefined(watched) && !Object.isNull(read) && watched.writing === 0 && this.isRecent(watched, read, true) ? read.status : this.recentOf(key);
  }

  // Ends the checks of a worktree whose status git took too long to read, until a read of it ends in time, the module writes to it or it shows again.
  public noteTimedOut(key: string): void {
    const watched = this.worktrees.get(key);
    if (Object.isUndefined(watched) || watched.isStopped)
      return;
    watched.isStopped = true;
    watched.isOldShown = true;
    this.log.write(Resources.formatStatusStopped(watched.worktree));
    this.onStopped(watched.key);
    if (watched.isRefreshingStopped)
      return;
    watched.isRefreshingStopped = true;
    this.track(this.refreshStoppedAsync(watched).finally(() => {
      watched.isRefreshingStopped = false;
    }));
  }

  // Answers the status a write may use in place of reading it again: the one the click was based on, when the watch has covered the whole
  // worktree since that read began and noticed nothing, even once every event of a change made before the click has come, as a file written
  // at the click shows by coming back. Otherwise null, and the write reads: so does one in a repository with submodules or other gitlinks,
  // whose heads move in git folders outside the watch, one whose git folder lies outside the watched tree, and one whose status reads
  // quicker than events are given to arrive.
  public async vouchAsync(key: string, basedOn: string, signal?: AbortSignal): Promise<GitStatus | null> {
    const watched = this.worktrees.get(key);
    const seen = watched?.seen ?? null;
    if (Object.isUndefined(watched) || Object.isNull(seen) || !this.vouches(watched, seen, basedOn)
      || seen.readAt - seen.mark.startedAt <= Resources.eventDeliveryMilliseconds || await this.hasSubmodulesAsync(watched, seen.status, signal))
      return null;
    const stops = Object.isUndefined(signal) ? watched.stop.signal : AbortSignal.any([signal, watched.stop.signal]);
    const isSynced = await this.syncTreeAsync(watched, stops);
    return isSynced && signal?.aborted !== true && this.vouches(watched, seen, basedOn) ? seen.status : null;
  }

  public async disposeAsync(): Promise<void> {
    this.isDisposed = true;
    for (const key of [...this.worktrees.keys()])
      this.unwatch(key);
    await Promise.all(this.running);
  }

  private vouches(watched: WatchedWorktree, seen: SeenStatus, basedOn: string): boolean {
    return watched.seen === seen && seen.status.fingerprint === basedOn && ChangeMonitor.isStill(watched, seen.mark) && this.coversWhole(watched)
      && !watched.isScheduled && !watched.isRefreshing && watched.checking === 0 && watched.changed.size === 0 && Object.isNull(watched.treeQuiet)
      && Object.isNull(watched.treeLongest) && Object.isNull(seen.status.operation) && !seen.status.truncated
      && this.clock.now() - seen.readAt <= Resources.vouchAgeMilliseconds;
  }

  // A .gitmodules file or index that can't be read counts as holding submodules, so the write reads again.
  private async hasSubmodulesAsync(watched: WatchedWorktree, status: GitStatus, signal: AbortSignal | undefined): Promise<boolean> {
    return status.entries.some(t => !Object.isNull(t.submodule))
      || await FilePresence.existsAsync(path.join(watched.folders.top, Resources.submodulesFile)).catch(() => true)
      || await this.gitlinks.hasAsync(watched.folders.top, signal).catch(() => true);
  }

  // Confirms that the tree watch has given every event of a change made before now: a watch gives its events in order, so once the event of
  // a file written now in the git folder comes back, any earlier change's has come too. False when it doesn't come back in time, or the git
  // folder lies outside the watched tree, so the write reads again.
  private async syncTreeAsync(watched: WatchedWorktree, signal: AbortSignal): Promise<boolean> {
    const relative = path.relative(watched.worktree, watched.folders.gitFolder);
    if (relative === Resources.parentFolder || relative.startsWith(`${Resources.parentFolder}${path.sep}`) || path.isAbsolute(relative))
      return false;
    const name = Resources.formatWatchCookie(randomUUID(), "");
    const file = path.join(watched.folders.gitFolder, name);
    const seen = Promise.withResolvers<boolean>();
    const done = new AbortController();
    watched.syncs.set(name, () => seen.resolve(true));
    this.cookies.add(file);
    try {
      await writeFile(file, "", { flag: "wx" });
      const timedOut = ChangeMonitor.waitAsync(Resources.eventDeliveryMilliseconds, AbortSignal.any([signal, done.signal])).then(() => false);
      return await Promise.race([seen.promise, timedOut]);
    } catch (error) {
      if (!FilePresence.isUnwritable(error))
        throw error;
      return false;
    } finally {
      done.abort();
      watched.syncs.delete(name);
      await rm(file, { force: true });
      this.cookies.delete(file);
    }
  }

  private coversWhole(watched: WatchedWorktree): boolean {
    return this.treeWatch === TreeWatch.Whole && watched.isTreeWatched && watched.start === WatchStart.Seen && !watched.isPolledAlways
      && !watched.isWatchLost && !Object.isNull(watched.poll);
  }

  // True for a second after a read no write came after, and, where a longer reuse is allowed, for as long as it took while the watch noticed nothing since it began.
  private isRecent(watched: WatchedWorktree, read: SeenStatus, isLonger: boolean): boolean {
    const longest = isLonger && ChangeMonitor.isStill(watched, read.mark) ? Math.max(Resources.statusReuseMilliseconds, read.took) : Resources.statusReuseMilliseconds;
    return read.mark.generation === watched.generation && this.clock.now() - read.readAt <= longest;
  }

  private static isStill(watched: WatchedWorktree, mark: ReadMark): boolean {
    return mark.watch === watched && watched.writing === 0 && watched.generation === mark.generation && watched.noticed === mark.noticed;
  }

  private addWatcher(watched: WatchedWorktree, folder: string, accepts: (name: string) => boolean, cookieExtension: string | undefined): WatchCookie | undefined {
    const cookie = Object.isUndefined(cookieExtension) ? undefined : new WatchCookie(folder, Resources.formatWatchCookie(randomUUID(), cookieExtension));
    try {
      this.openWatch(watched, folder, false, name => {
        if (!Object.isUndefined(cookie) && name === cookie.name)
          cookie.markSeen();
        else if (Object.isNull(name)) {
          this.ignored.forgetIndex(watched.folders.top);
          this.noteAny(watched);
        } else if (accepts(name))
          this.noteAny(watched);
      }, isLate => {
        // What changed before the watch ran is read now, also in a folder with a cookie, which may be gone by then.
        if (isLate)
          this.noteAny(watched);
      }, () => this.pollAlways(watched));
      return cookie;
    } catch (error) {
      this.log.write(Resources.formatWatchFailed(folder, String(error)));
      this.pollAlways(watched);
      return undefined;
    }
  }

  private noteAny(watched: WatchedWorktree): void {
    watched.noticed += 1;
    this.schedule(watched);
  }

  private acceptsGitFile(watched: WatchedWorktree, name: string): boolean {
    if (name === Resources.indexFile) {
      this.ignored.forgetIndex(watched.folders.top);
      watched.folderTree?.recheck();
    }
    return Resources.watchedGitFiles.includes(name);
  }

  private addTreeWatcher(watched: WatchedWorktree): void {
    try {
      this.openWatch(watched, watched.worktree, true, name => this.noteTreeChange(watched, name), isLate => {
        watched.isTreeWatched = true;
        if (isLate)
          this.noteTreeChange(watched, null);
      }, () => {
        watched.isTreeWatched = false;
      });
    } catch (error) {
      this.log.write(Resources.formatWatchFailed(watched.worktree, String(error)));
    }
  }

  // Tells the start as late when it came after the watch was opened, as macOS starts one, so a change in between went unheard.
  private openWatch(watched: WatchedWorktree, folder: string, isRecursive: boolean, change: (name: string | null) => void, start: (isLate: boolean) => void,
    lose: () => void): void {
    let isOpened = false;
    const watcher = this.watches.open(folder, isRecursive, {
      onStarted: () => start(isOpened),
      onChanged: change,
      onFailed: failure => {
        this.log.write(Resources.formatWatchFailed(folder, failure));
        watched.isWatchLost = true;
        watcher[Symbol.dispose]();
        lose();
      }
    });
    isOpened = true;
    watched.watchers.push(watcher);
  }

  private startFolderTree(watched: WatchedWorktree): void {
    const tree: FolderTreeWatch = new FolderTreeWatch(watched.worktree, watched.folders.top, this.ignored, name => this.noteTreeChange(watched, name),
      error => this.loseFolderTree(watched, tree, Resources.formatWatchFailed(watched.worktree, String(error))),
      folder => this.log.write(Resources.formatWatchRefused(folder)));
    watched.folderTree = tree;
    this.track(tree.startAsync().then(() => {
      watched.isTreeWatched ||= watched.folderTree === tree;
    }, (error: unknown) => this.loseFolderTree(watched, tree, Resources.formatWatchFailed(watched.worktree, String(error)))));
  }

  private loseFolderTree(watched: WatchedWorktree, tree: FolderTreeWatch, line: string): void {
    if (watched.folderTree !== tree)
      return;
    ChangeMonitor.stopFolderTree(watched);
    this.log.write(line);
  }

  // A watch of the whole tree stays open while its worktree is hidden, so only the folders' own watch ends here.
  private static stopFolderTree(watched: WatchedWorktree): void {
    if (Object.isNull(watched.folderTree))
      return;
    watched.folderTree.close();
    watched.folderTree = null;
    watched.isTreeWatched = false;
  }

  // The module's own files count as no change only inside the git folder, so a worktree file of the same name still does. Windows also reports
  // the git folder's own entry when a file in it is written or removed, as each vouch's file is; a change in the git folder that counts comes
  // under the file's own name, so the bare entry is no change.
  private noteTreeChange(watched: WatchedWorktree, name: string | null): void {
    const gitFolder: string = path.relative(watched.worktree, watched.folders.gitFolder);
    if (!Object.isNull(name) && name.startsWith(`${gitFolder}${path.sep}`) && path.basename(name).startsWith(Resources.watchCookiePrefix)) {
      watched.syncs.get(path.basename(name))?.();
      return;
    }
    if (name === gitFolder)
      return;
    // An event without a name may be of an ignore file, so what git ignores is asked again.
    if (Object.isNull(name))
      this.ignored.forgetIndex(watched.folders.top);
    watched.noticed += 1;
    if (Object.isNull(watched.poll))
      return;
    if (Object.isNull(name)) {
      this.schedule(watched);
      return;
    }
    watched.changed.add(name);
    if (!Object.isNull(watched.treeQuiet))
      timers.clearTimeout(watched.treeQuiet);
    const check = (): void => this.checkTree(watched);
    watched.treeQuiet = timers.setTimeout(check, Resources.treeQuietMilliseconds);
    watched.treeLongest ??= timers.setTimeout(check, Resources.treeLongestWaitMilliseconds);
  }

  private checkTree(watched: WatchedWorktree): void {
    ChangeMonitor.endTreeWaits(watched);
    const names = [...watched.changed];
    watched.changed.clear();
    watched.checking += 1;
    this.track(this.ignored.hasShownAsync(watched.folders.top, names, watched.stop.signal).finally(() => {
      watched.checking -= 1;
    }).then(isShown => {
      if (isShown)
        this.schedule(watched);
    }, (error: unknown) => {
      if (watched.stop.signal.aborted)
        return;
      this.log.write(Resources.formatIgnoreCheckFailed(watched.worktree, String(error)));
      this.schedule(watched);
    }));
  }

  private static endTreeWaits(watched: WatchedWorktree): void {
    for (const timer of [watched.treeQuiet, watched.treeLongest])
      if (!Object.isNull(timer))
        timers.clearTimeout(timer);
    watched.treeQuiet = null;
    watched.treeLongest = null;
  }

  private async startAsync(watched: WatchedWorktree, cookies: readonly WatchCookie[]): Promise<WatchStart> {
    for (const cookie of cookies)
      await this.removeLeftoversAsync(cookie.folder, cookie.name.endsWith(Resources.lockExtension));
    const tick = new AbortController();
    const ended = AbortSignal.any([tick.signal, watched.stop.signal]);
    let touching: Promise<void> = Promise.resolve();
    try {
      for (const cookie of cookies)
        await this.writeCookieAsync(cookie);
      touching = ChangeMonitor.touchAsync(cookies, ended);
      await Promise.race([
        Promise.all(cookies.map(async t => t.seen.promise)),
        ChangeMonitor.waitAsync(Resources.changePollMilliseconds, ended),
        touching
      ]);
    } finally {
      tick.abort();
      try {
        await touching;
      } finally {
        for (const cookie of cookies.filter(t => t.isWritten)) {
          await rm(cookie.file, { force: true });
          this.cookies.delete(cookie.file);
        }
      }
    }
    for (const cookie of cookies.filter(t => t.isWritten && !t.isSeen && !watched.stop.signal.aborted))
      this.log.write(Resources.formatCookieUnseen(cookie.folder));
    if (watched.stop.signal.aborted)
      return WatchStart.Stopped;
    return !watched.isPolledAlways && cookies.every(t => t.isSeen) ? WatchStart.Seen : WatchStart.Backstop;
  }

  private static async touchAsync(cookies: readonly WatchCookie[], signal: AbortSignal): Promise<void> {
    for (;;) {
      await ChangeMonitor.waitAsync(Resources.cookieTouchMilliseconds, signal);
      if (signal.aborted)
        return;
      for (const cookie of cookies.filter(t => t.isWritten && !t.isSeen)) {
        try {
          await writeFile(cookie.file, "");
        } catch (error) {
          if (!FilePresence.isUnwritable(error))
            throw error;
        }
      }
    }
  }

  private async removeLeftoversAsync(folder: string, isLock: boolean): Promise<void> {
    let names: string[];
    try {
      names = await readdir(folder);
    } catch (error) {
      if (FilePresence.isUnwritable(error))
        return;
      throw error;
    }
    for (const name of names) {
      const file = path.join(folder, name);
      if (name.startsWith(Resources.watchCookiePrefix) && name.endsWith(Resources.lockExtension) === isLock && !this.cookies.has(file))
        await rm(file, { force: true });
    }
  }

  private async writeCookieAsync(cookie: WatchCookie): Promise<void> {
    this.cookies.add(cookie.file);
    try {
      await writeFile(cookie.file, "", { flag: "wx" });
      cookie.isWritten = true;
    } catch (error) {
      this.cookies.delete(cookie.file);
      if (!FilePresence.isUnwritable(error))
        throw error;
      this.log.write(Resources.formatCookieUnwritten(cookie.folder, String(error)));
    }
  }

  private pollAlways(watched: WatchedWorktree): void {
    if (watched.isPolledAlways || this.home.asksForAccess(watched.worktree))
      return;
    watched.isPolledAlways = true;
    this.track(this.pollAsync(watched, watched.stop.signal, () => Resources.changePollMilliseconds));
  }

  // Checks the worktree though nothing was noticed in it, by a read that begins from now on.
  private ask(watched: WatchedWorktree): void {
    watched.askedAt = this.clock.now();
    this.schedule(watched);
  }

  // Answers the visible period a check may run in now, or null when none may: while a write runs, after git took too long, while no window shows the worktree, or for the
  // home folder macOS asks about. Every check passes here as it is scheduled and again as its pause and the reads before it end.
  private checkPeriodOf(watched: WatchedWorktree): AbortSignal | null {
    return watched.isStopped ? null : this.shownPeriodOf(watched);
  }

  private shownPeriodOf(watched: WatchedWorktree): AbortSignal | null {
    return watched.writing > 0 || Object.isNull(watched.poll) || this.home.asksForAccess(watched.worktree) ? null : watched.poll.signal;
  }

  private schedule(watched: WatchedWorktree): void {
    if (watched.isScheduled || Object.isNull(this.checkPeriodOf(watched)))
      return;
    watched.isScheduled = true;
    watched.running = watched.running.then(() => this.debounceAsync(watched));
    this.track(watched.running);
  }

  private track(work: Promise<void>): void {
    this.running.add(work);
    const done = (): void => void this.running.delete(work);
    void work.then(done, done);
  }

  private async debounceAsync(watched: WatchedWorktree): Promise<void> {
    let restsUntil: number;
    do {
      // An answer that is there already waits for no rest, but a change that comes before it is told does.
      restsUntil = Object.isNull(ChangeMonitor.answerOf(watched)) ? watched.restsUntil : 0;
      const pause = new AbortController();
      watched.pause = pause;
      await ChangeMonitor.waitAsync(Math.max(Resources.changeDebounceMilliseconds, restsUntil - this.clock.now()), AbortSignal.any([watched.stop.signal, pause.signal]));
      watched.pause = null;
      await ChangeMonitor.readsEndAsync(watched);
      if (watched.stop.signal.aborted)
        return;
      // A read that ended meanwhile sets a pause of its own, unless it answers the check.
    } while (watched.restsUntil > restsUntil && !Object.isNull(this.checkPeriodOf(watched)) && Object.isNull(ChangeMonitor.answerOf(watched)));
    watched.isScheduled = false;
    const period = this.checkPeriodOf(watched);
    if (!Object.isNull(period))
      await this.refreshAsync(watched, AbortSignal.any([period, watched.stop.signal]));
  }

  private async pollAsync(watched: WatchedWorktree, signal: AbortSignal, interval: () => number): Promise<void> {
    for (;;) {
      await ChangeMonitor.waitAsync(interval(), signal);
      if (signal.aborted)
        return;
      // A read or a check still to come finds what this one would, and asking anew would make a view's read too old to answer that check.
      if (watched.reads.size === 0 && !watched.isScheduled)
        this.ask(watched);
    }
  }

  private static waitAsync(milliseconds: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted)
      return Promise.resolve();
    return new Promise<void>(resolve => {
      const done = (): void => {
        timers.clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer: NodeJS.Timeout = timers.setTimeout(done, milliseconds);
      signal.addEventListener("abort", done, { once: true });
    });
  }

  // Checks a worktree while it shows: the signal ends as it hides, and showing again starts a check of its own.
  private async refreshAsync(watched: WatchedWorktree, signal: AbortSignal): Promise<void> {
    const answer = ChangeMonitor.answerOf(watched);
    if (!Object.isNull(answer)) {
      this.tell(watched, answer.status, answer.mark);
      await this.refreshIndexAsync(watched, signal);
      return;
    }
    const mark = new ReadMark(watched, watched.generation, watched.noticed, this.clock.now());
    watched.isRefreshing = true;
    let hasYielded: boolean = false;
    let hasEnded: boolean = false;
    try {
      const status = await this.statuses.checkAsync(watched.folders, signal);
      hasEnded = true;
      if (!signal.aborted && ChangeMonitor.isStill(watched, mark))
        watched.seen = new SeenStatus(status, mark, this.clock.now());
      if (!signal.aborted && watched.generation === mark.generation)
        this.tell(watched, status, mark);
    } catch (error) {
      hasYielded = error instanceof RunYieldedException;
      if (error instanceof ProgramTimedOutException)
        this.noteTimedOut(watched.key);
      else if (!hasYielded && !signal.aborted)
        this.log.write(Resources.formatRefreshFailed(watched.worktree, String(error)));
    } finally {
      watched.isRefreshing = false;
      // A check that didn't end sets no pause, and leaves the one a view's read has set since.
      if (!hasYielded && !signal.aborted)
        this.rest(watched, mark, hasEnded);
    }
    if (hasYielded)
      this.schedule(watched);
    else if (hasEnded && !watched.isStopped)
      await this.refreshIndexAsync(watched, signal);
  }

  // Has git refresh a copy of the index after a slow status, which the next ones read, so they are quick. Once for each index, and again when a status takes over twice as long
  // as the first after a refresh, as when the files' times moved once more.
  private async refreshIndexAsync(watched: WatchedWorktree, signal: AbortSignal): Promise<void> {
    if (watched.took < Resources.slowStatusMilliseconds || watched.writing > 0 || signal.aborted)
      return;
    const index = await IndexCopies.markAsync(watched.folders.gitFolder);
    if (index !== watched.refreshedIndex || watched.took > Resources.staleStatusFactor * watched.tookRefreshed)
      await this.tryRefreshIndexAsync(watched, index, signal);
  }

  // Answers whether git reads a refreshed copy now, or null when a read came first or the index changed, so it is worth another try.
  private async tryRefreshIndexAsync(watched: WatchedWorktree, index: string | null, signal: AbortSignal): Promise<boolean | null> {
    try {
      const isRefreshed = await this.indexes.refreshAsync(watched.folders, signal);
      if (!isRefreshed && index !== await IndexCopies.markAsync(watched.folders.gitFolder))
        return null;
      ChangeMonitor.noteRefresh(watched, index);
      return isRefreshed;
    } catch (error) {
      if (error instanceof RunYieldedException || signal.aborted)
        return null;
      ChangeMonitor.noteRefresh(watched, index);
      this.log.write(Resources.formatIndexNotRefreshed(watched.worktree, String(error)));
      return false;
    }
  }

  private static noteRefresh(watched: WatchedWorktree, index: string | null): void {
    watched.refreshedIndex = index;
    watched.tookRefreshed = 0;
  }

  // No check runs after git took too long, so the index is refreshed without one, and the checks go on once it is. An index that was refreshed before is refreshed again only
  // when a status ended in time since. A try that something came before is made again after the longest pause, while a window shows the worktree.
  private async refreshStoppedAsync(watched: WatchedWorktree): Promise<void> {
    for (;;) {
      await ChangeMonitor.readsEndAsync(watched);
      const period = this.shownPeriodOf(watched);
      if (!watched.isStopped || watched.stop.signal.aborted || Object.isNull(period))
        return;
      const signal = AbortSignal.any([period, watched.stop.signal]);
      const index = await IndexCopies.markAsync(watched.folders.gitFolder);
      const isRefreshed = index === watched.refreshedIndex && watched.tookRefreshed === 0 ? false : await this.tryRefreshIndexAsync(watched, index, signal);
      if (isRefreshed === true && watched.isStopped) {
        watched.isStopped = false;
        watched.restsUntil = 0;
        this.ask(watched);
      }
      if (!Object.isNull(isRefreshed))
        return;
      await ChangeMonitor.waitAsync(Resources.changeLongestPauseMilliseconds, signal);
    }
  }

  private static async readsEndAsync(watched: WatchedWorktree): Promise<void> {
    while (watched.reads.size > 0 && !watched.stop.signal.aborted)
      await Promise.race([...watched.reads].map(t => t.promise));
  }

  // Lets the next check wait after a status, a check's or a view's, for longer the longer it took. Only one that ended says how long a status takes since the last refresh:
  // one that was stopped or failed would have the index refreshed again and again.
  private rest(watched: WatchedWorktree, mark: ReadMark, hasEnded: boolean): void {
    const now = this.clock.now();
    watched.took = now - mark.startedAt;
    if (hasEnded && watched.tookRefreshed === 0)
      watched.tookRefreshed = watched.took;
    watched.restsUntil = now + Math.min(Resources.changeLongestPauseMilliseconds, watched.took * Resources.changePauseFactor);
  }

  // Answers the status a read of another part of the module found since the last check was asked for, when it says all that check would.
  private static answerOf(watched: WatchedWorktree): SeenStatus | null {
    const { seen } = watched;
    return !Object.isNull(seen) && ChangeMonitor.isStill(watched, seen.mark) && seen.mark.startedAt > watched.askedAt ? seen : null;
  }

  private tell(watched: WatchedWorktree, status: GitStatus, mark: ReadMark): void {
    if (status.fingerprint === watched.fingerprint && !watched.isOldShown)
      return;
    watched.isOldShown = false;
    watched.fingerprint = status.fingerprint;
    watched.told = new SeenStatus(status, mark, this.clock.now());
    watched.isTold = true;
    watched.read = watched.told;
    this.onChanged(watched.key, ++this.sequence);
  }
}
