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

import { LinesRefusedException } from "../exceptions/lines-refused.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { SideText } from "../models/side-text.ts";
import { TextHunk } from "../models/text-hunk.ts";
import { Resources } from "../resources.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import { IndexPatcher } from "./index-patcher.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Puts one side's lines of a change in the place of the other's in the index, and leaves every other line of it as it is.
export class ChangeWriter implements IGitWrite {
  public readonly method: string;
  public readonly undo: UndoMode = UndoMode.Index;
  private readonly patcher: IndexPatcher;
  private readonly change: GitChangeParams;
  private readonly staged: boolean;

  public constructor(runner: ProgramRunner, filters: FilterOptionsReader, change: GitChangeParams, staged: boolean) {
    this.patcher = new IndexPatcher(runner, filters, change.path);
    this.change = change;
    this.staged = staged;
    this.method = staged ? GitNames.unstageChangeMethod : GitNames.stageChangeMethod;
  }

  public refuse(): void {}

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const hunks = await this.patcher.readHunksAsync(folders.top, this.staged, [Resources.wholeFileContextOption], signal);
    const original = new SideText(ChangeWriter.sideOf(hunks, Resources.removedMark));
    const modified = new SideText(ChangeWriter.sideOf(hunks, Resources.addedMark));
    const { originalStart, originalEnd, modifiedStart, modifiedEnd } = this.change;
    const index = this.staged ? modified : original;
    const after = this.staged
      ? ChangeWriter.replaced(modified, modifiedStart, modifiedEnd, original, originalStart, originalEnd)
      : ChangeWriter.replaced(original, originalStart, originalEnd, modified, modifiedStart, modifiedEnd);
    if (Object.isNull(after) || after === index.text)
      throw new LinesRefusedException(Resources.changeNotFound);
    await this.patcher.applyAsync(folders, [TextHunk.of(index.text, after)], [], signal);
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

  // One side's whole text, as the diff has the file's every line; a line with no break at its end has git's note after it.
  private static sideOf(hunks: Buffer, mark: string): string {
    const lines: string[] = [];
    let isOfSide = false;
    for (const line of (hunks.toString(Resources.latin1Encoding).match(Resources.gitLinePattern) ?? []).slice(1)) {
      if (line.startsWith(Resources.noteMark)) {
        if (isOfSide)
          lines.push(String(lines.pop()).slice(0, -Resources.lineEnd.length));
        continue;
      }
      isOfSide = line.startsWith(mark) || line.startsWith(Resources.contextMark);
      if (isOfSide)
        lines.push(line.slice(mark.length));
    }
    return lines.join("");
  }
}
