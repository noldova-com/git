/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { DialogService } from "@noldova/ui.components.angular";

import { GitDiscardDialogComponent } from "../components/git-discard-dialog/git-discard-dialog.component.ts";
import { GitDiscardOutcome } from "../enums/git-discard-outcome.ts";
import type { IGitDiscardAsk } from "../interfaces/i-git-discard-ask.ts";
import type { GitWriteTarget } from "../models/git-write-target.ts";
import { Resources } from "../../resources.ts";
import type { GitViewStateService } from "./git-view-state.service.ts";

export class GitDiscards {
  // Asks before it discards what `read` finds in the status shown now, and asks again with what it finds then when that status moved meanwhile.
  // Once the view shows another repository, nothing is asked or discarded, and a warning says so.
  public static async askAsync(state: GitViewStateService, dialogs: DialogService, read: () => IGitDiscardAsk | null): Promise<void> {
    const asked: IGitDiscardAsk | null = read();
    if (Object.isNull(asked))
      return;
    await state.target()?.askAsync(async target => {
      const undoable: boolean = await state.canUndoDiscardAsync();
      if (await state.hasLeftAsync(target.folder, Resources.discardLabel))
        return null;
      const isDiscarded: boolean = await GitDiscards.confirmAsync(dialogs, asked, undoable);
      return isDiscarded && !await state.hasLeftAsync(target.folder, Resources.discardLabel) ? true : null;
    }, async target => {
      const outcome: GitDiscardOutcome = await (Object.isNull(asked.paths) ? state.discardAllAsync(target) : state.discardAsync(asked.paths, target));
      if (outcome === GitDiscardOutcome.Moved)
        await GitDiscards.askAsync(state, dialogs, read);
    });
  }

  private static confirmAsync(dialogs: DialogService, asked: IGitDiscardAsk, undoable: boolean): Promise<boolean> {
    const dialog = dialogs.open(GitDiscardDialogComponent, ".cancel");
    dialog.componentRef?.setInput("path", asked.path);
    dialog.componentRef?.setInput("untracked", asked.untracked);
    dialog.componentRef?.setInput("undoable", undoable);
    dialog.componentRef?.setInput("files", asked.files);
    dialog.componentRef?.setInput("everything", Object.isNull(asked.paths));
    dialog.componentRef?.setInput("newFiles", asked.newFiles);
    return new Promise(resolve => {
      dialog.componentInstance?.answered.subscribe(isDiscarded => {
        dialog.close();
        resolve(isDiscarded);
      });
    });
  }
}
