/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { DataDirectory } from "@noldova/desktop.runtime";

import { DatabaseFiles } from "../models/database-files.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

export class AppDatabases {
  public static readonly none: AppDatabases = new AppDatabases(null);
  private readonly directory: DataDirectory | null;

  public constructor(directory: DataDirectory | null) {
    this.directory = directory;
  }

  public static of(moduleFolder: string, platform: NodeJS.Platform): AppDatabases {
    return platform === "win32" ? AppDatabases.none : new AppDatabases(new DataDirectory(path.dirname(path.dirname(moduleFolder))));
  }

  public async includesAsync(file: string): Promise<boolean> {
    if (Object.isNull(this.directory))
      return false;
    const stats = await AppDatabases.statAsync(file);
    return !Object.isNull(stats) && (await this.listAsync()).includes(stats);
  }

  public async listAsync(): Promise<DatabaseFiles> {
    if (Object.isNull(this.directory))
      return DatabaseFiles.none;
    const { ownershipDatabase, shellDatabase, backupsFolder, modulesFolder } = this.directory;
    const modules = await AppDatabases.namesAsync(modulesFolder);
    const databases = await Promise.all(modules.map(t => AppDatabases.locateAsync(path.join(modulesFolder, t))));
    const files = [ownershipDatabase, shellDatabase, path.join(backupsFolder, Resources.backupGuardFile), ...databases.flat()];
    const found = await Promise.all(files.flatMap(t => Resources.databaseFileSuffixes.map(u => AppDatabases.statAsync(`${t}${u}`))));
    return new DatabaseFiles(found.filter(t => !Object.isNull(t)));
  }

  private static async locateAsync(folder: string): Promise<readonly string[]> {
    const names = await AppDatabases.namesAsync(folder);
    return names.filter(t => t.endsWith(Resources.databaseExtension)).map(t => path.join(folder, t));
  }

  private static async namesAsync(folder: string): Promise<readonly string[]> {
    return await AppDatabases.unlessGoneAsync(readdir(folder)) ?? [];
  }

  private static async statAsync(file: string): Promise<BigIntStats | null> {
    return await AppDatabases.unlessGoneAsync(stat(file, { bigint: true }));
  }

  private static async unlessGoneAsync<T>(operation: Promise<T>): Promise<T | null> {
    try {
      return await operation;
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
