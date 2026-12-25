/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";
import type { UndoHistory } from "@noldova/code.editor";
import type { DocumentDiff } from "@noldova/code.editor.diff";
import type { DiffPlace } from "@noldova/code.editor.diff.angular";

import type { GitChangeActions } from "./git-change-actions.ts";
import { GitDiffTexts } from "./git-diff-texts.ts";

export class GitDiffView {
  public readonly diff: DocumentDiff;
  public readonly history: UndoHistory;
  public readonly actions: GitChangeActions;
  public readonly isCompared: Signal<boolean>;
  public readonly startPlace: DiffPlace | null;

  public constructor(diff: DocumentDiff, history: UndoHistory, actions: GitChangeActions, isCompared: Signal<boolean>, startPlace: DiffPlace | null) {
    this.diff = diff;
    this.history = history;
    this.actions = actions;
    this.isCompared = isCompared;
    this.startPlace = startPlace;
  }

  public texts(): GitDiffTexts {
    return GitDiffTexts.of(this.diff.original.text(), this.diff.modified.text());
  }

  public shows(original: string, modified: string): boolean {
    return GitDiffTexts.lines(this.diff.original.text()) === GitDiffTexts.lines(original) && GitDiffTexts.lines(this.diff.modified.text()) === GitDiffTexts.lines(modified);
  }
}
