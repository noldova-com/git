/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";

import { GitCommitDraft } from "../models/git-commit-draft.ts";
import { GitFolderKeys } from "./git-folder-keys.ts";
import { GitWindowStorage } from "./git-window-storage.ts";

export class GitCommitDrafts {
  private static readonly KEY: string = "git.commitDrafts";
  private static readonly LIMIT: number = 20;

  public static messageOf(folder: string | null): string {
    return GitCommitDrafts.read().find(t => GitCommitDrafts.isOf(t, folder))?.message ?? "";
  }

  public static keep(folder: string | null, message: string): void {
    if (Object.isNull(folder))
      return;
    const others: readonly GitCommitDraft[] = GitCommitDrafts.read().filter(t => !GitCommitDrafts.isOf(t, folder));
    const drafts: readonly GitCommitDraft[] = message.trim().length === 0 ? others : [new GitCommitDraft(folder, message), ...others];
    GitWindowStorage.write(GitCommitDrafts.KEY, drafts.slice(0, GitCommitDrafts.LIMIT).map(t => t.toJson()));
  }

  public static forget(folder: string | null): void {
    GitCommitDrafts.keep(folder, "");
  }

  private static read(): readonly GitCommitDraft[] {
    const drafts: GitCommitDraft[] = [];
    for (const value of GitWindowStorage.readArray(GitCommitDrafts.KEY))
      try {
        drafts.push(GitCommitDraft.fromJson(JsonReader.fromValue(value)));
      }
      catch {
      }
    return drafts;
  }

  private static isOf(draft: GitCommitDraft, folder: string | null): boolean {
    return !Object.isNull(folder) && GitFolderKeys.ofWindow.isSame(draft.folder, folder);
  }
}
