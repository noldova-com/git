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
import { GitHistoryTabTitles } from "./git-history-tab-titles.ts";
import { GitWorkspaces } from "./git-workspaces.ts";

export class GitWorkspacePages {
  private static turn: Promise<void> = Promise.resolve();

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
    return GitWorkspacePages.inTurnAsync(async () => await GitWorkspacePages.openNowAsync(context, folder));
  }

  public static followClosed(context: IWindowPartContext): () => void {
    return context.onDocumentClosed(Resources.historyDocumentName, () => {
      void GitWorkspacePages.inTurnAsync(async () => {
        for (const [folder, title] of GitHistoryTabTitles.of(await context.listOpenDocumentsAsync(Resources.historyDocumentName) ?? []))
          context.updateDocument(Resources.historyDocumentName, folder, { title });
      }).catch((error: unknown) => context.log(Resources.formatHistoryTabsNotRenamed(String(error))));
    });
  }

  // The window answers the open tabs only once every part is active, so an activation must not wait for this.
  public static labelRestored(context: IWindowPartContext): void {
    void GitWorkspacePages.labelRestoredAsync(context)
      .catch((error: unknown) => context.log(Resources.formatHistoryTabsUnlabeled(String(error))));
  }

  // The window restores a tab with the title it was saved with and without its icon.
  private static async labelRestoredAsync(context: IWindowPartContext): Promise<void> {
    for (const [folder, title] of GitHistoryTabTitles.of(await context.listOpenDocumentsAsync(Resources.historyDocumentName) ?? []))
      context.updateDocument(Resources.historyDocumentName, folder, { title, imageGlyph: Resources.viewIcon });
  }

  private static async openNowAsync(context: IWindowPartContext, folder: string): Promise<void> {
    const open: readonly string[] = await context.listOpenDocumentsAsync(Resources.historyDocumentName) ?? [];
    const instance: string = open.find(t => GitFolderKeys.ofWindow.isSame(t, folder)) ?? GitFolderKeys.trimmed(folder);
    for (const [openFolder, title] of GitHistoryTabTitles.of([...new Set([...open, instance])]))
      if (openFolder === instance)
        context.openDocument(Resources.historyDocumentName, instance, title, { imageGlyph: Resources.viewIcon });
      else
        context.updateDocument(Resources.historyDocumentName, openFolder, { title });
  }

  private static inTurnAsync(work: () => Promise<void>): Promise<void> {
    const done: Promise<void> = GitWorkspacePages.turn.then(work);
    GitWorkspacePages.turn = done.then(() => undefined, () => undefined);
    return done;
  }
}
