/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";

import { GitDiffPage } from "../models/git-diff-page.ts";
import type { GitDiffPicture } from "../models/git-diff-picture.ts";
import type { GitDiffTarget } from "../models/git-diff-target.ts";

// The window's open diff documents, so the Git view can mark the row of the file whose diff is in the active tab.
export class GitDiffPages {
  private static readonly pages: WritableSignal<readonly GitDiffPage[]> = signal<readonly GitDiffPage[]>([]);
  private static nextInstance: string | null = null;
  private static left: GitDiffPicture | null = null;

  // Null while the active tab holds no diff.
  public static readonly current: Signal<GitDiffTarget | null> = computed(() => GitDiffPages.pages().find(t => t.active())?.target() ?? null);

  public static follow(target: Signal<GitDiffTarget>, active: Signal<boolean>, picture: () => GitDiffPicture | null,
    canCloseAsync: () => Promise<boolean>): () => void {
    const page: GitDiffPage = new GitDiffPage(target, active, picture, canCloseAsync);
    GitDiffPages.pages.update(t => [...t, page]);

    return () => GitDiffPages.pages.update(t => t.filter(u => u !== page));
  }

  public static canCloseAsync(instance: string): Promise<boolean> {
    return GitDiffPages.pages().find(t => t.target().toInstance() === instance)?.canCloseAsync() ?? Promise.resolve(true);
  }

  public static leaveFor(instance: string): void {
    const page: GitDiffPage | undefined = GitDiffPages.pages().find(t => t.active());
    GitDiffPages.nextInstance = instance;
    GitDiffPages.left = Object.isUndefined(page) || page.target().toInstance() === instance ? null : page.picture();
  }

  public static takeLeft(instance: string): GitDiffPicture | null {
    const left: GitDiffPicture | null = GitDiffPages.nextInstance === instance ? GitDiffPages.left : null;
    GitDiffPages.left = null;

    return left?.isOver === false ? left : null;
  }
}
