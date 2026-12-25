/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, signal, type Signal, type WritableSignal } from "@angular/core";
import type { UndoHistory } from "@noldova/code.editor";
import type { DocumentDiff, LineChange } from "@noldova/code.editor.diff";
import type { DiffPlace } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";

import { GitChangeActions } from "./git-change-actions.ts";
import { GitDiffTexts } from "./git-diff-texts.ts";

export class GitDiffView {
  public readonly diff: DocumentDiff;
  public readonly history: UndoHistory;
  // The editor keeps the actions it was given for each change, so it gets new ones whenever they can differ.
  public readonly actions: Signal<GitChangeActions>;
  public readonly isCompared: Signal<boolean>;
  public readonly startPlace: DiffPlace | null;
  // Whether the changes are those of the texts as they are now: they aren't while a comparison runs, nor after one that failed.
  private readonly isCurrent: WritableSignal<boolean>;

  public constructor(diff: DocumentDiff, history: UndoHistory, staged: boolean, canStage: Signal<boolean>, canRevert: boolean, isCompared: Signal<boolean>,
    startPlace: DiffPlace | null) {
    this.diff = diff;
    this.history = history;
    this.isCurrent = signal(GitDiffView.isUpToDate(diff));
    this.actions = computed(() => new GitChangeActions(staged, this.isCurrent(), canStage(), canRevert));
    this.isCompared = isCompared;
    this.startPlace = startPlace;
    diff.onChange(() => this.isCurrent.set(GitDiffView.isUpToDate(diff)));
  }

  // A button can still be pressed before the page shows that its change is gone.
  public canAct(change: LineChange): boolean {
    return this.isCurrent() && this.diff.changes.any(t => t === change);
  }

  public texts(): GitDiffTexts {
    return GitDiffTexts.of(this.diff.original.text(), this.diff.modified.text());
  }

  public shows(original: string, modified: string): boolean {
    return GitDiffTexts.lines(this.diff.original.text()) === GitDiffTexts.lines(original) && GitDiffTexts.lines(this.diff.modified.text()) === GitDiffTexts.lines(modified);
  }

  private static isUpToDate(diff: DocumentDiff): boolean {
    return !diff.pending && !diff.failed;
  }
}
