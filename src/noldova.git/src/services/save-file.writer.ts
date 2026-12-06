/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { constants } from "node:fs";
import { type FileHandle, lstat, open } from "node:fs/promises";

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
    const handle = await SaveFileWriter.openAsync(target);
    try {
      await this.saveAsync(handle, target);
    } finally {
      await handle.close();
    }
  }

  private async saveAsync(handle: FileHandle, target: string): Promise<void> {
    const [opened, entry] = await Promise.all([handle.stat({ bigint: true }), lstat(target, { bigint: true })]);
    if (!entry.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino)
      throw new FileNotSavableException();
    const current = opened.size > BigInt(Resources.fileTextBytes) ? null : FileText.decode(await handle.readFile());
    if (Object.isNull(current) || SaveFileWriter.comparable(current) !== SaveFileWriter.comparable(this.expected))
      throw new FileChangedException();
    const text = FileText.withEndingsOf(this.text, FileText.withoutBom(current));
    const bytes = Buffer.from(FileText.hasBom(current) ? `${Resources.byteOrderMark}${text}` : text, Resources.utf8Encoding);
    await handle.truncate(0);
    await SaveFileWriter.writeAllAsync(handle, bytes);
  }

  private static async writeAllAsync(handle: FileHandle, bytes: Buffer): Promise<void> {
    let written = 0;
    while (written < bytes.length) {
      const { bytesWritten } = await handle.write(bytes, written, bytes.length - written, written);
      if (bytesWritten === 0)
        throw new FileNotSavableException();
      written += bytesWritten;
    }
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

  private static async openAsync(target: string): Promise<FileHandle> {
    try {
      return await open(target, constants.O_RDWR | constants.O_NOFOLLOW);
    } catch (error) {
      if (FilePresence.isUnsavable(error))
        throw new FileNotSavableException();
      throw error;
    }
  }

  private static comparable(text: string): string {
    return FileText.withLineFeeds(FileText.withoutBom(text));
  }
}
