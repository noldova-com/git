/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readFile, writeFile } from "node:fs/promises";

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { GitNames, UndoMode } from "@noldova/git.protocol";

import { FileChangedException } from "../exceptions/file-changed.exception.ts";
import { FileNotSavableException } from "../exceptions/file-not-savable.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { FileText } from "../models/file-text.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import { WorktreeFile } from "./worktree-file.ts";

export class SaveFileWriter implements IGitWrite {
  public readonly method: string = GitNames.saveFileMethod;
  public readonly undo: UndoMode = UndoMode.None;
  private readonly file: string;
  private readonly text: string;
  private readonly expected: string;

  public constructor(file: string, text: string, expected: string) {
    this.file = file;
    this.text = text;
    this.expected = expected;
  }

  public refuse(): void {}

  public isBasedOnStatus(): boolean {
    return false;
  }

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  public async runAsync(folders: RepositoryFolders): Promise<void> {
    const target = await SaveFileWriter.targetAsync(folders, this.file);
    const stats = await FilePresence.entryAsync(target);
    if (Object.isNull(stats) || !stats.isFile())
      throw new FileNotSavableException();
    const current = stats.size > Resources.fileTextBytes ? null : FileText.decode(await readFile(target));
    if (Object.isNull(current) || SaveFileWriter.comparable(current) !== SaveFileWriter.comparable(this.expected))
      throw new FileChangedException();
    const text = current.includes(Resources.carriageReturnLineFeed)
      ? FileText.withLineFeeds(this.text).replaceAll(Resources.lineFeed, Resources.carriageReturnLineFeed)
      : this.text;
    await writeFile(target, FileText.hasBom(current) ? `${Resources.byteOrderMark}${text}` : text, Resources.utf8Encoding);
  }

  private static async targetAsync(folders: RepositoryFolders, file: string): Promise<string> {
    try {
      return await WorktreeFile.targetAsync(folders, file);
    } catch (error) {
      if (FilePresence.isGone(error))
        throw new FileNotSavableException();
      throw error;
    }
  }

  private static comparable(text: string): string {
    return FileText.withLineFeeds(FileText.withoutBom(text));
  }
}
