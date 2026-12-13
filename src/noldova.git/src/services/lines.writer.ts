/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { GitNames, type GitStatus, UndoMode } from "@noldova/git.protocol";

import { LinesRefusedException } from "../exceptions/lines-refused.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Required } from "../models/required.ts";
import { Resources } from "../resources.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import { IndexPatcher } from "./index-patcher.ts";
import type { ProgramRunner } from "./program-runner.ts";

interface IPatchHunk {
  readonly oldStart: string;
  readonly newStart: string;
  readonly lines: Buffer[];
  oldCount: number;
  newCount: number;
  changes: boolean;
  kept: boolean;
}

export class LinesWriter implements IGitWrite {
  public readonly method: string;
  public readonly undo: UndoMode = UndoMode.Index;
  private readonly patcher: IndexPatcher;
  private readonly lines: ReadonlySet<number>;
  private readonly staged: boolean;

  public constructor(runner: ProgramRunner, filters: FilterOptionsReader, path: string, lines: readonly number[], staged: boolean) {
    this.patcher = new IndexPatcher(runner, filters, path);
    this.lines = new Set(lines);
    this.staged = staged;
    this.method = staged ? GitNames.unstageLinesMethod : GitNames.stageLinesMethod;
  }

  public refuse(): void {}

  public async requestAsync(): Promise<IPermissionRequest | null> {
    return null;
  }

  public async runAsync(folders: RepositoryFolders, _status: GitStatus, signal?: AbortSignal): Promise<void> {
    const hunks = this.chosenOf(await this.patcher.readHunksAsync(folders.top, this.staged, [], signal));
    await this.patcher.applyAsync(folders, hunks, this.staged ? [Resources.reverseOption] : [], signal);
  }

  private chosenOf(body: Buffer): readonly Buffer[] {
    const hunks: IPatchHunk[] = [];
    let index = 0;
    for (const line of LinesWriter.split(body)) {
      const header = Resources.hunkPattern.exec(line.toString(Resources.latin1Encoding));
      if (Object.isNull(header))
        this.add(Required.at(hunks, hunks.length - 1, Resources.applyCommand, Resources.unknownLinePart), line, this.lines.has(index++));
      else
        hunks.push({
          oldStart: Required.at(header, 1, Resources.applyCommand, Resources.shortHunkPart), newStart: Required.at(header, 3, Resources.applyCommand, Resources.shortHunkPart),
          lines: [], oldCount: 0, newCount: 0, changes: false, kept: false
        });
    }
    const chosen = hunks.filter(t => t.changes);
    if (chosen.length === 0)
      throw new LinesRefusedException(Resources.linesNotChosen);
    const end = Buffer.from(Resources.lineEnd);
    return chosen.flatMap(t => [Buffer.from(Resources.formatHunkHeader(t.oldStart, t.oldCount, t.newStart, t.newCount)), ...t.lines.flatMap(u => [u, end])]);
  }

  private add(hunk: IPatchHunk, line: Buffer, isChosen: boolean): void {
    const mark = line[0];
    if (mark === Resources.backslashByte) {
      if (hunk.kept)
        hunk.lines.push(line);
      return;
    }
    const isChange = mark === Resources.addedByte || mark === Resources.removedByte;
    hunk.kept = !isChange || isChosen || (mark === Resources.addedByte) === this.staged;
    if (!hunk.kept)
      return;
    const shown = isChange && !isChosen ? Buffer.concat([Buffer.from(Resources.wordSeparator), line.subarray(1)]) : line;
    hunk.changes ||= isChange && isChosen;
    hunk.lines.push(shown);
    hunk.oldCount += Number(shown[0] !== Resources.addedByte);
    hunk.newCount += Number(shown[0] !== Resources.removedByte);
  }

  private static split(bytes: Buffer): Buffer[] {
    const lines: Buffer[] = [];
    let start = 0;
    for (let end = bytes.indexOf(Resources.lineEndByte); end >= 0; end = bytes.indexOf(Resources.lineEndByte, start)) {
      lines.push(bytes.subarray(start, end));
      start = end + 1;
    }
    return lines;
  }
}
