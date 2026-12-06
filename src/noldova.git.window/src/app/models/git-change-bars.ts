/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";
import { CodeBarAction } from "@noldova/code.editor.angular";
import { DiffSide, type DocumentDiff, type LineChange } from "@noldova/code.editor.diff";
import { DiffBar, type IDiffBars } from "@noldova/code.editor.diff.angular";
import { type IReadOnlyList, List } from "@noldova/context.collections";

import { Resources } from "../../resources.ts";

export class GitChangeBars implements IDiffBars {
  public static readonly stage: CodeBarAction = new CodeBarAction(Resources.stageChangeAction, Resources.stageChangeLabel, Resources.stageIcon);
  public static readonly unstage: CodeBarAction = new CodeBarAction(Resources.unstageChangeAction, Resources.unstageChangeLabel, Resources.unstageIcon);
  public static readonly revert: CodeBarAction = new CodeBarAction(Resources.revertChangeAction, Resources.revertChangeLabel, Resources.discardIcon);

  private readonly diff: DocumentDiff;
  private readonly staged: boolean;
  private readonly canStage: Signal<boolean>;
  private readonly canRevert: boolean;

  public constructor(diff: DocumentDiff, staged: boolean, canStage: Signal<boolean>, canRevert: boolean) {
    this.diff = diff;
    this.staged = staged;
    this.canStage = canStage;
    this.canRevert = canRevert;
  }

  public barsOf(change: LineChange): IReadOnlyList<DiffBar> {
    const actions: readonly CodeBarAction[] = this.staged ? [GitChangeBars.unstage]
      : [...this.canStage() ? [GitChangeBars.stage] : [], ...this.canRevert ? [GitChangeBars.revert] : []];

    return new List<DiffBar>([new DiffBar(DiffSide.Modified, Resources.formatChangeNote(change.index + 1, this.diff.changes.count()), null,
      new List<CodeBarAction>(actions))]);
  }
}
