/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdir, rm } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";

import { ContentMark } from "../models/content-mark.ts";
import { KeptFile } from "../models/kept-file.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import type { FileCopier } from "./file-copier.ts";
import { FilePresence } from "./file-presence.ts";

// What an earlier run of the app left in a repository's git folder because it ended during a save: a copy, or the old content of a file written in place.
export class UnfinishedSaves {
  private readonly post: (notification: NotificationPost) => void;
  private readonly copier: FileCopier;
  private readonly session: string;
  private readonly databases: AppDatabases;
  private readonly told: Set<string> = new Set();

  public constructor(post: (notification: NotificationPost) => void, copier: FileCopier, session: string, databases: AppDatabases) {
    this.post = post;
    this.copier = copier;
    this.session = session;
    this.databases = databases;
  }

  // Says once per run which files a save left cut short and where their old content is, and removes what no save needs any more.
  public async tellAsync(folders: RepositoryFolders): Promise<void> {
    for (const name of await UnfinishedSaves.namesAsync(folders.gitFolder)) {
      const folder = path.join(folders.gitFolder, name);
      const copied = Resources.saveCopyPattern.exec(name);
      const marks = Resources.unfinishedSavePattern.exec(name);
      try {
        if (!Object.isNull(copied) && this.hasEnded(copied[1], copied[2]))
          await this.copier.removeAsync(folder);
        if (!Object.isNull(marks) && this.hasEnded(marks[3], marks[4]) && !this.told.has(folder))
          await this.tellOfAsync(folders.top, folder, marks[1], marks[2]);
      } catch (error) {
        if (!FilePresence.isUnreadable(error))
          throw error;
      }
    }
  }

  // Whether the run that made a folder is over. Another app that still runs may be in the middle of its save. An earlier run can have had this one's process
  // id, which the session tells apart.
  private hasEnded(processId: string | undefined, session: string | undefined): boolean {
    if (session === this.session)
      return false;
    const id = Number(processId);
    return id === process.pid || !UnfinishedSaves.isRunning(id);
  }

  private static isRunning(processId: number): boolean {
    try {
      process.kill(processId, 0);
      return true;
    } catch (error) {
      // The system refuses to signal another person's process, which runs all the same.
      return !(error instanceof Error && "code" in error && error.code === "ESRCH");
    }
  }

  private async tellOfAsync(top: string, folder: string, next: string | undefined, old: string | undefined): Promise<void> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    // Links count too, so nothing the person put there goes with the rest.
    const files = await Promise.all(entries.filter(t => !t.isDirectory()).map(async t => {
      const file = path.join(t.parentPath, t.name);
      const targetMark = await this.markAsync(path.join(top, path.relative(folder, file)));
      return new KeptFile(file, await ContentMark.ofFileAsync(file) === old, targetMark === next || targetMark === old);
    }));
    // Only what the app wrote is removed, once the file is whole. No file is left once the person has deleted the old content.
    if (files.every(t => t.isOld && t.isTargetWhole)) {
      await rm(folder, { recursive: true, force: true });
      return;
    }
    const kept = files.find(t => t.isOld && !t.isTargetWhole);
    // Anything else stays, and nothing is said of it: old content the person has changed, a file they put beside it, or content kept only in part, by a
    // save that ended before it wrote to the file, which can't be told from a changed one.
    if (Object.isUndefined(kept))
      return;
    this.told.add(folder);
    const text = Resources.formatSaveFoundCutShort(path.relative(folder, kept.file), kept.file);
    const kind = QualifiedName.parse(Resources.warningKind);
    this.post(new NotificationPost(kind, folder, Resources.saveCutShortTitle, text, NotificationSeverity.Warning, null, [], null));
  }

  // Null for a file that is gone, can't be read or isn't a regular one.
  private async markAsync(file: string): Promise<string | null> {
    try {
      return await this.databases.includesAsync(file) ? null : await ContentMark.ofFileAsync(file);
    } catch (error) {
      if (!FilePresence.isUnreadable(error))
        throw error;
      return null;
    }
  }

  private static async namesAsync(gitFolder: string): Promise<readonly string[]> {
    try {
      return await readdir(gitFolder);
    } catch (error) {
      if (!FilePresence.isUnreadable(error))
        throw error;
      return [];
    }
  }
}
