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
import { type GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";
import type { DialogService } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import { GitRepositoryScanDialogComponent } from "../components/git-repository-scan-dialog/git-repository-scan-dialog.component.ts";
import type { GitFolderLook } from "../models/git-folder-look.ts";
import { GitRecentRepositories } from "./git-recent-repositories.ts";
import { GitWorkspacePages } from "./git-workspace-pages.ts";

export class GitRepositoryScans {
  public static offer(dialogs: DialogService, folder: string, scan: GitRepositoryScan, add: (folders: readonly string[]) => void): void {
    const dialog = dialogs.open(GitRepositoryScanDialogComponent, ".open");
    dialog.componentRef?.setInput("folder", folder);
    dialog.componentRef?.setInput("repositories", scan.repositories);
    dialog.componentRef?.setInput("end", scan.end);
    dialog.componentInstance?.answered.subscribe(chosen => {
      dialog.close();
      if (!Object.isNull(chosen))
        add(chosen);
    });
  }

  public static offerAsTabs(dialogs: DialogService, context: IWindowPartContext, errors: ErrorHandler, folder: string, scan: GitRepositoryScan): void {
    GitRepositoryScans.offer(dialogs, folder, scan, chosen => {
      for (const repository of chosen) {
        GitRecentRepositories.remember(repository);
        GitWorkspacePages.openRepository(context, repository, errors);
      }
    });
  }

  public static foundIn(look: GitFolderLook): GitRepositoryScan | null {
    const scan: GitRepositoryScan | null = look.scan();
    return Object.isNull(scan) || !GitRepositoryScans.holdsBelow(scan) ? null : scan;
  }

  public static holdsBelow(scan: GitRepositoryScan): boolean {
    return scan.end !== ScanEnd.Repository && scan.repositories.length > 0;
  }

  public static belowTextOf(folder: string, scan: GitRepositoryScan): string {
    if (GitRepositoryScans.holdsBelow(scan))
      return Resources.formatChooseBelow(folder);
    if (scan.end === ScanEnd.Unreadable)
      return Resources.formatUnreadableBelow(folder);
    return scan.end === ScanEnd.FolderLimit ? Resources.formatNoneInFirstBelow(folder) : Resources.formatNoneBelow(folder);
  }
}
