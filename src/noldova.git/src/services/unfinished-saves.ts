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
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { FileCopier } from "./file-copier.ts";
import { FilePresence } from "./file-presence.ts";

// What an earlier run of the app left in a repository's git folder because it ended during a save: a copy, or the old content of a file written in place.
export class UnfinishedSaves {
  private readonly post: (notification: NotificationPost) => void;
  private readonly copier: FileCopier;
  private readonly session: string;
  private readonly told: Set<string> = new Set();

  public constructor(post: (notification: NotificationPost) => void, copier: FileCopier, session: string) {
    this.post = post;
    this.copier = copier;
    this.session = session;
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
    const files = entries.filter(t => t.isFile()).map(t => path.join(t.parentPath, t.name));
    const whole = await Promise.all(files.map(t => UnfinishedSaves.isWholeAsync(path.join(top, path.relative(folder, t)), next, old)));
    // No file is left once the person has deleted the old content.
    if (files.length === 0 || whole.includes(true)) {
      await rm(folder, { recursive: true, force: true });
      return;
    }
    const marks = await Promise.all(files.map(t => ContentMark.ofFileAsync(t)));
    const kept = files.find((_file, index) => marks[index] === old);
    // Content that isn't the old one, as when the person has changed it, stays, and nothing is said of it.
    if (Object.isUndefined(kept))
      return;
    this.told.add(folder);
    const text = Resources.formatSaveFoundCutShort(path.relative(folder, kept), kept);
    const kind = QualifiedName.parse(Resources.warningKind);
    this.post(new NotificationPost(kind, folder, Resources.saveCutShortTitle, text, NotificationSeverity.Warning, null, [], null));
  }

  private static async isWholeAsync(file: string, next: string | undefined, old: string | undefined): Promise<boolean> {
    try {
      const mark = await ContentMark.ofFileAsync(file);
      return mark === next || mark === old;
    } catch (error) {
      if (!FilePresence.isUnreadable(error))
        throw error;
      return false;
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
