/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { type GitChangeParams, GitNames, type GitStatus, UndoMode } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { FileChangedException } from "../exceptions/file-changed.exception.ts";
import type { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { LinesRefusedException } from "../exceptions/lines-refused.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { FileText } from "../models/file-text.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { SideText } from "../models/side-text.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { TextHunk } from "../models/text-hunk.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { FileTextsReader } from "./file-texts.reader.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import { IndexPatcher } from "./index-patcher.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Puts one side's lines of a change in the place of the other's in the index, and leaves every other line of it as it is.
export class ChangeWriter implements IGitWrite {
  public readonly method: string;
  public readonly comparison: WriteComparison = WriteComparison.Index;
  public readonly undo: UndoMode = UndoMode.Index;
  private readonly patcher: IndexPatcher;
  private readonly texts: FileTextsReader;
  private readonly change: GitChangeParams;
  private readonly staged: boolean;

  public constructor(runner: ProgramRunner, databases: AppDatabases, filters: FilterOptionsReader, change: GitChangeParams, staged: boolean) {
    this.patcher = new IndexPatcher(runner, filters, change.path);
    this.texts = new FileTextsReader(runner, databases);
    this.change = change;
    this.staged = staged;
    this.method = staged ? GitNames.unstageChangeMethod : GitNames.stageChangeMethod;
  }

  public refuse(): void {}

  // It compares both sides of its file with the ones that were shown.
  public takesStaged(): readonly string[] {
    return [];
  }

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  public async runAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const originalPath = this.staged ? StatusPaths.originalOf(status, this.change.path) : null;
    const { rows } = await this.patcher.readAsync(folders.top, this.staged, signal, originalPath);
    const [before, after] = [ChangeWriter.sideOf(rows, Resources.removedMark), ChangeWriter.sideOf(rows, Resources.addedMark)];
    if (!FileText.isShownAs(before, this.change.original) || !FileText.isShownAs(after, this.change.modified))
      throw await this.refusalAsync(folders, originalPath, signal);
    const [original, modified] = [new SideText(FileText.withoutBom(before)), new SideText(FileText.withoutBom(after))];
    const { originalStart, originalEnd, modifiedStart, modifiedEnd } = this.change;
    const index = this.staged ? after : before;
    const written = this.staged
      ? ChangeWriter.replaced(modified, modifiedStart, modifiedEnd, original, originalStart, originalEnd)
      : ChangeWriter.replaced(original, originalStart, originalEnd, modified, modifiedStart, modifiedEnd);
    if (Object.isNull(written) || written === FileText.withoutBom(index))
      throw new LinesRefusedException(Resources.changeNotFound);
    const hunk = TextHunk.of(index, FileText.hasBom(index) ? `${Resources.byteOrderMark}${written}` : written, Resources.utf8Encoding);
    await this.patcher.applyAsync(folders, hunk, signal);
  }

  // The texts git compares aren't the ones the person saw: either the file has changed since, or it still shows them and a filter gives git other lines.
  private async refusalAsync(folders: RepositoryFolders, originalPath: string | null, signal?: AbortSignal): Promise<GitFailureException> {
    const texts = await this.texts.readAsync(folders, this.change.path, this.staged, signal, originalPath);
    return FileText.isShownAs(texts.original, this.change.original) && FileText.isShownAs(texts.modified, this.change.modified)
      ? new LinesRefusedException(Resources.changeFiltered) : new FileChangedException();
  }

  // Null when the two texts can't hold the change: a range past a text's end, or one that reaches the end of only one text.
  private static replaced(text: SideText, start: number, end: number, from: SideText, fromStart: number, fromEnd: number): string | null {
    if (end > text.lineCount || fromEnd > from.lineCount || (end === text.lineCount) !== (fromEnd === from.lineCount))
      return null;
    // Last lines that come or go take the break before them along, as no break follows them.
    const takesBreak = end === text.lineCount && (start === end || fromStart === fromEnd) && start > 0 && fromStart > 0;
    const [cut, fromCut] = takesBreak ? [text.endOf(start - 1), from.endOf(fromStart - 1)] : [text.startOf(start), from.startOf(fromStart)];
    return `${text.text.slice(0, cut)}${from.text.slice(fromCut, from.startOf(fromEnd))}${text.text.slice(text.startOf(end))}`;
  }

  // One side's whole text, as the diff has the file's every line, or null when it isn't UTF-8; a line with no break at its end has git's note after it.
  private static sideOf(rows: readonly string[], mark: string): string | null {
    const lines: string[] = [];
    let isOfSide = false;
    for (const line of rows) {
      if (line.startsWith(Resources.noteMark)) {
        if (isOfSide)
          lines.push(String(lines.pop()).slice(0, -Resources.lineEnd.length));
        continue;
      }
      isOfSide = line.startsWith(mark) || line.startsWith(Resources.contextMark);
      if (isOfSide)
        lines.push(line.slice(mark.length));
    }
    return FileText.decode(Buffer.from(lines.join(""), Resources.latin1Encoding));
  }
}
