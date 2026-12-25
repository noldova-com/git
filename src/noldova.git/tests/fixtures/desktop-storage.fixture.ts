/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { DataDirectory, ModuleDatabase, OwnershipLock, ShellDatabase, ShellMigrations } from "@noldova/desktop.runtime";

import { WorktreeTable } from "../../src/services/worktree-table.ts";

// Desktop's data folder and databases, which the tests of a file share, since making and closing them waits for the disk about twelve times.
export class DesktopStorage {
  public static readonly MODULE: string = "git";
  private static readonly CLEAR: string = "DELETE FROM worktrees";
  private readonly folder: string;
  private readonly lock: OwnershipLock;

  public readonly shell: ShellDatabase;
  public readonly database: ModuleDatabase;
  public readonly workFolder: string;
  public readonly directory: DataDirectory;

  private constructor(folder: string, directory: DataDirectory, lock: OwnershipLock, shell: ShellDatabase, database: ModuleDatabase) {
    this.folder = folder;
    this.directory = directory;
    this.lock = lock;
    this.shell = shell;
    this.database = database;
    this.workFolder = path.join(folder, "work", DesktopStorage.MODULE);
  }

  public static async createAsync(): Promise<DesktopStorage> {
    const folder = await mkdtemp(path.join(tmpdir(), "git-desktop-"));
    const directory = new DataDirectory(folder);
    const lock = OwnershipLock.acquire(directory);
    const shell = await ShellDatabase.openAsync(lock, ShellMigrations.all);
    const database = await ModuleDatabase.openAsync(directory, DesktopStorage.MODULE, [WorktreeTable.migration]);
    return new DesktopStorage(folder, directory, lock, shell, database);
  }

  public async clearAsync(): Promise<void> {
    this.database.run(DesktopStorage.CLEAR);
    await rm(this.workFolder, { recursive: true, force: true });
  }

  public async disposeAsync(): Promise<void> {
    this.database.close();
    // The shell database saves on threads of its own, which would still write into the folder while it is removed.
    await this.shell.shellSaves.endAsync();
    this.shell.close();
    this.lock.release();
    await rm(this.folder, { recursive: true, force: true });
  }
}
