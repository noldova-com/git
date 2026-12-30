/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ErrorHandler } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import { Resources } from "../../resources.ts";
import type { GitWorkspace } from "../models/git-workspace.ts";
import { GitFolderKeys } from "./git-folder-keys.ts";
import { GitWorkspaces } from "./git-workspaces.ts";

export class GitWorkspacePages {
  private static opening: Promise<void> = Promise.resolve();

  public static open(context: IWindowPartContext, id: string | null): void {
    const workspace: GitWorkspace | null = Object.isNull(id) ? null : GitWorkspaces.find(id);
    if (Object.isNull(workspace))
      context.openDocument(Resources.workspaceDocumentName, Resources.openRepositoriesInstance, Resources.dashboardTitle);
    else
      context.openDocument(Resources.workspaceDocumentName, workspace.id, workspace.name);
  }

  public static openRepository(context: IWindowPartContext, folder: string, errors: ErrorHandler): void {
    void GitWorkspacePages.openRepositoryAsync(context, folder).catch((error: unknown) => errors.handleError(error));
  }

  public static openRepositoryAsync(context: IWindowPartContext, folder: string): Promise<void> {
    const opened: Promise<void> = GitWorkspacePages.opening.then(async () => await GitWorkspacePages.openNowAsync(context, folder));
    GitWorkspacePages.opening = opened.then(() => undefined, () => undefined);
    return opened;
  }

  // The window answers the open tabs only once every part is active, so an activation must not wait for this.
  public static labelRestored(context: IWindowPartContext): void {
    void GitWorkspacePages.labelRestoredAsync(context)
      .catch((error: unknown) => context.log(Resources.formatHistoryTabsUnlabeled(String(error))));
  }

  // The window restores a tab with the title it was saved with and without its icon.
  private static async labelRestoredAsync(context: IWindowPartContext): Promise<void> {
    for (const folder of await context.listOpenDocumentsAsync(Resources.historyDocumentName) ?? [])
      context.updateDocument(Resources.historyDocumentName, folder, { title: Resources.formatHistoryTabTitle(folder), imageGlyph: Resources.viewIcon });
  }

  private static async openNowAsync(context: IWindowPartContext, folder: string): Promise<void> {
    const open: readonly string[] | null = await context.listOpenDocumentsAsync(Resources.historyDocumentName);
    const instance: string = open?.find(t => GitFolderKeys.ofWindow.isSame(t, folder)) ?? GitFolderKeys.trimmed(folder);
    context.openDocument(Resources.historyDocumentName, instance, Resources.formatHistoryTabTitle(instance), { imageGlyph: Resources.viewIcon });
  }
}
