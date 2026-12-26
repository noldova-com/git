/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DiffAction, type IDiffActions } from "@noldova/code.editor.diff.angular";
import { type IReadOnlyList, List } from "@noldova/context.collections";

import { Resources } from "../../resources.ts";

export class GitChangeActions implements IDiffActions {
  public static readonly stage: DiffAction = new DiffAction(Resources.stageChangeAction, Resources.stageIcon, Resources.stageChangeLabel);
  public static readonly unstage: DiffAction = new DiffAction(Resources.unstageChangeAction, Resources.unstageIcon, Resources.unstageChangeLabel);
  public static readonly revert: DiffAction = new DiffAction(Resources.revertChangeAction, Resources.discardIcon, Resources.revertChangeLabel);

  private readonly staged: boolean;
  private readonly isCurrent: boolean;
  private readonly canStage: boolean;
  private readonly canRevert: boolean;

  public constructor(staged: boolean, isCurrent: boolean, canStage: boolean, canRevert: boolean) {
    this.staged = staged;
    this.isCurrent = isCurrent;
    this.canStage = canStage;
    this.canRevert = canRevert;
  }

  public actionsOf(): IReadOnlyList<DiffAction> {
    if (!this.isCurrent)
      return new List<DiffAction>();
    if (this.staged)
      return new List<DiffAction>([GitChangeActions.unstage]);

    return new List<DiffAction>([...this.canStage ? [GitChangeActions.stage] : [], ...this.canRevert ? [GitChangeActions.revert] : []]);
  }
}
