/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IPermissionRequest } from "@noldova/desktop.runtime";
import { type DiffHunk, GitNames, type GitStatus, LineKind, UndoMode } from "@noldova/git.protocol";

import { WriteComparison } from "../enums/write-comparison.ts";
import { FileChangedException } from "../exceptions/file-changed.exception.ts";
import { LinesRefusedException } from "../exceptions/lines-refused.exception.ts";
import type { IGitWrite } from "../interfaces/i-git-write.ts";
import { ChosenLines } from "../models/chosen-lines.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { TextHunk } from "../models/text-hunk.ts";
import type { WholeFileDiff } from "../models/whole-file-diff.ts";
import { Resources } from "../resources.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import { IndexPatcher } from "./index-patcher.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class LinesWriter implements IGitWrite {
  public readonly method: string;
  public readonly comparison: WriteComparison = WriteComparison.Index;
  public readonly undo: UndoMode = UndoMode.Index;
  private readonly patcher: IndexPatcher;
  private readonly path: string;
  private readonly lines: ReadonlySet<number>;
  private readonly shown: readonly string[];
  private readonly staged: boolean;

  public constructor(runner: ProgramRunner, filters: FilterOptionsReader, path: string, lines: readonly number[], hunks: readonly DiffHunk[], staged: boolean) {
    this.patcher = new IndexPatcher(runner, filters, path);
    this.path = path;
    this.lines = new Set(lines);
    this.shown = hunks.flatMap(t => t.lines.map(u => JSON.stringify(u.toJson())));
    this.staged = staged;
    this.method = staged ? GitNames.unstageLinesMethod : GitNames.stageLinesMethod;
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
    const diff = await this.patcher.readAsync(folders.top, this.staged, signal, this.staged ? StatusPaths.originalOf(status, this.path) : null);
    const { index, written } = new ChosenLines(diff.rows, this.chosenIn(diff), this.staged);
    if (Object.isNull(written))
      throw new LinesRefusedException(Resources.linesUnclear);
    if (written === index)
      throw new LinesRefusedException(Resources.linesSame);
    await this.patcher.applyAsync(folders, TextHunk.of(index, written, Resources.latin1Encoding), signal);
  }

  // The chosen lines by their place in the whole file's diff, which has every line the person saw and, besides them, only lines that don't change.
  private chosenIn(diff: WholeFileDiff): ReadonlySet<number> {
    const chosen = new Set<number>();
    let next = 0;
    let isPastShown = false;
    for (const [place, line] of diff.lines.entries()) {
      if (JSON.stringify(line.toJson()) !== this.shown[next]) {
        if (line.kind !== LineKind.Context && !(isPastShown && line.kind === LineKind.NoNewlineAtEnd))
          throw new FileChangedException();
        isPastShown = true;
        continue;
      }
      if (this.lines.has(next) && (line.kind === LineKind.Added || line.kind === LineKind.Removed))
        chosen.add(place);
      next++;
      isPastShown = false;
    }
    if (next < this.shown.length)
      throw new FileChangedException();
    if (chosen.size < this.lines.size)
      throw new LinesRefusedException(Resources.linesNotChosen);
    return chosen;
  }
}
