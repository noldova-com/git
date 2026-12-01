/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IWindowPartContext } from "@noldova/desktop.window";
import { GitFolderParams } from "@noldova/git.protocol";

import { GitPart } from "../enums/git-part.ts";
import { Resources } from "../../resources.ts";
import { GitHistoryAsks } from "./git-history-asks.ts";
import { GitViewOptions } from "./git-view-options.ts";

export class GitHistorySelection {
  public static isAvailable(): boolean {
    return GitViewOptions.takes(GitPart.History);
  }

  public static async selectAsync(context: IWindowPartContext, folder: string, commitId: string): Promise<void> {
    GitHistoryAsks.ask(folder, commitId);
    await context.runCommandAsync(Resources.openHistoryCommand, new GitFolderParams(folder).toJson());
  }
}
