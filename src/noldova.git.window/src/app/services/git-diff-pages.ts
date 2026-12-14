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
import type { GitDiffTarget } from "../models/git-diff-target.ts";

// The window's open diff documents, so the Git view can mark the row of the file whose diff is in the active tab.
export class GitDiffPages {
  private static readonly pages: WritableSignal<readonly GitDiffPage[]> = signal<readonly GitDiffPage[]>([]);

  // Null while the active tab holds no diff.
  public static readonly current: Signal<GitDiffTarget | null> = computed(() => GitDiffPages.pages().find(t => t.active())?.target() ?? null);

  public static follow(target: Signal<GitDiffTarget>, active: Signal<boolean>): () => void {
    const page: GitDiffPage = new GitDiffPage(target, active);
    GitDiffPages.pages.update(t => [...t, page]);

    return () => GitDiffPages.pages.update(t => t.filter(u => u !== page));
  }
}
