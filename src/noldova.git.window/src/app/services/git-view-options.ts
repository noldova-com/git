/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";

import { GitPart } from "../enums/git-part.ts";

export class GitViewOptions {
  // The choice the window part activated with, null while it isn't active.
  private static fixedInlineDiff: boolean | null = null;

  public static readonly showsBranch: WritableSignal<boolean> = signal(true);
  public static readonly showsAiFeatures: WritableSignal<boolean> = signal(false);
  public static readonly showsInlineDiff: WritableSignal<boolean> = signal(true);
  public static readonly parts: WritableSignal<readonly GitPart[] | null> = signal(null);

  public static get offersInlineDiff(): boolean {
    return GitViewOptions.fixedInlineDiff ?? GitViewOptions.showsInlineDiff();
  }

  // Keeps the choice as it is now until the returned function is called, so a later change reaches no view.
  public static fix(): () => void {
    GitViewOptions.fixedInlineDiff = GitViewOptions.showsInlineDiff();

    return () => {
      GitViewOptions.fixedInlineDiff = null;
    };
  }

  public static takes(part: GitPart): boolean {
    const parts: readonly GitPart[] | null = GitViewOptions.parts();
    if (Object.isNull(parts) || parts.includes(part))
      return true;
    const opensCommits: boolean = parts.includes(GitPart.Repository) || parts.includes(GitPart.Workspaces);
    if (part === GitPart.Commit)
      return opensCommits;
    return part === GitPart.History && (opensCommits || parts.includes(GitPart.Commit));
  }
}
