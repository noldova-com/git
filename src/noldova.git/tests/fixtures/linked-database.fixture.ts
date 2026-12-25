/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { DataDirectory } from "@noldova/desktop.runtime";

import { AppDatabases } from "../../src/services/app-databases.ts";
import type { CleanUps } from "./clean-ups.fixture.ts";

export class LinkedDatabase {
  private readonly file: string;

  public readonly databases: AppDatabases;

  private constructor(directory: DataDirectory) {
    this.file = directory.locateModuleDatabase("notes");
    this.databases = new AppDatabases(directory);
  }

  public static async createAsync(content: string, cleanUps: CleanUps): Promise<LinkedDatabase> {
    const folder = await mkdtemp(path.join(tmpdir(), "git-linked-database-"));
    cleanUps.add(() => rm(folder, { recursive: true, force: true }));
    const linked = new LinkedDatabase(new DataDirectory(folder));
    await mkdir(path.dirname(linked.file), { recursive: true });
    await writeFile(linked.file, content);
    return linked;
  }

  public async linkAsync(...parts: readonly string[]): Promise<void> {
    const target = path.join(...parts);
    await rm(target, { force: true });
    await link(this.file, target);
  }

  public textAsync(): Promise<string> {
    return readFile(this.file, "utf8");
  }
}
