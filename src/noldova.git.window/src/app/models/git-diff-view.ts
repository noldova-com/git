/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { UndoHistory } from "@noldova/code.editor";
import type { DocumentDiff } from "@noldova/code.editor.diff";

import { Resources } from "../../resources.ts";
import type { GitChangeBars } from "./git-change-bars.ts";

export class GitDiffView {
  public readonly diff: DocumentDiff;
  public readonly history: UndoHistory;
  public readonly bars: GitChangeBars;

  public constructor(diff: DocumentDiff, history: UndoHistory, bars: GitChangeBars) {
    this.diff = diff;
    this.history = history;
    this.bars = bars;
  }

  public shows(original: string, modified: string): boolean {
    return GitDiffView.lines(this.diff.original.text()) === GitDiffView.lines(original) && GitDiffView.lines(this.diff.modified.text()) === GitDiffView.lines(modified);
  }

  private static lines(text: string): string {
    return text.replaceAll(Resources.carriageReturnLineFeed, Resources.lineFeed);
  }
}
