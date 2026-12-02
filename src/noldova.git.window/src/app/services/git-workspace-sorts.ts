/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";

import { GitWorkspacePageSort } from "../models/git-workspace-page-sort.ts";
import type { GitWorkspaceSort } from "../models/git-workspace-sort.ts";
import { GitWindowStorage } from "./git-window-storage.ts";

// Each workspace page's chosen order, kept in the window's storage so a restart keeps it.
export class GitWorkspaceSorts {
  private static readonly KEY: string = "git.workspaceSorts";
  private static readonly sorts: WritableSignal<ReadonlyMap<string, GitWorkspaceSort>> = signal<ReadonlyMap<string, GitWorkspaceSort>>(new Map());

  public static readonly chosen: Signal<ReadonlyMap<string, GitWorkspaceSort>> = GitWorkspaceSorts.sorts.asReadonly();

  public static restore(): void {
    const sorts: Map<string, GitWorkspaceSort> = new Map();
    for (const value of GitWindowStorage.readArray(GitWorkspaceSorts.KEY))
      try {
        const kept: GitWorkspacePageSort | null = GitWorkspacePageSort.fromJson(JsonReader.fromValue(value));
        if (!Object.isNull(kept))
          sorts.set(kept.page, kept.sort);
      }
      catch {
      }
    GitWorkspaceSorts.sorts.set(sorts);
  }

  public static choose(page: string, sort: GitWorkspaceSort): void {
    GitWorkspaceSorts.save(new Map([...GitWorkspaceSorts.sorts(), [page, sort]]));
  }

  // Back to the page's own order: a workspace's, which Move up and Move down set.
  public static clear(page: string): void {
    GitWorkspaceSorts.save(new Map([...GitWorkspaceSorts.sorts()].filter(([id]) => id !== page)));
  }

  private static save(sorts: ReadonlyMap<string, GitWorkspaceSort>): void {
    GitWorkspaceSorts.sorts.set(sorts);
    GitWindowStorage.write(GitWorkspaceSorts.KEY, [...sorts].map(([id, chosen]) => new GitWorkspacePageSort(id, chosen).toJson()));
  }
}
