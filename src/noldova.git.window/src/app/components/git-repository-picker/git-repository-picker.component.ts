/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, DestroyRef, effect, inject, linkedSignal, type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { MenuComponent, MenuItemComponent, MenuTriggerDirective, TooltipDirective } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitRepositoryHints } from "../../models/git-repository-hints.ts";
import type { GitRepositorySummary } from "../../models/git-repository-summary.ts";
import { GitWorkspaceRow } from "../../models/git-workspace-row.ts";
import type { GitFolderRoots } from "../../services/git-folder-roots.ts";
import { GitFolder } from "../../services/git-folder.ts";
import { GitRecentRepositories } from "../../services/git-recent-repositories.ts";
import { GitRepositorySummaries } from "../../services/git-repository-summaries.ts";

@Component({
  selector: "nol-git-repository-picker",
  imports: [MenuComponent, MenuItemComponent, MenuTriggerDirective, TooltipDirective],
  templateUrl: "./git-repository-picker.component.html",
  styleUrl: "./git-repository-picker.component.css"
})
export class GitRepositoryPickerComponent {
  private readonly summaries: GitRepositorySummaries = new GitRepositorySummaries(inject(WindowPartTokens.context));

  protected readonly resources: typeof Resources = Resources;
  protected readonly roots: Signal<GitFolderRoots | null> = GitFolder.roots;
  protected readonly repositories: Signal<readonly string[]> = computed(() => this.roots()?.repositories() ?? []);
  private readonly hints: Signal<ReadonlyMap<string, string>> = computed(() => GitRepositoryHints.of(this.repositories()));
  private readonly showing: Signal<string | null> = computed(() => {
    const folder: string | null = GitFolder.folder();
    return !GitFolder.isOverridden() || (!Object.isNull(folder) && this.repositories().includes(folder)) ? folder : null;
  });
  protected readonly shown: Signal<string | null> = linkedSignal<string | null, string | null>({
    source: this.showing,
    computation: (folder, previous) => Object.isUndefined(previous) || !untracked(() => GitFolder.isOpening()) ? folder : previous.value
  });
  protected readonly isOpen: WritableSignal<boolean> = signal(false);

  public constructor() {
    effect(onCleanup => {
      const folder: string | null = this.repositories().length > 1 ? this.shown() : null;
      if (Object.isNull(folder))
        return;
      untracked(() => this.summaries.watch(folder));
      onCleanup(() => this.summaries.unwatch(folder));
    });
    inject(DestroyRef).onDestroy(() => this.summaries.dispose());
  }

  protected nameOf(folder: string): string {
    return GitRecentRepositories.nameOf(folder);
  }

  protected hintOf(folder: string): string | null {
    return this.hints().get(folder) ?? null;
  }

  protected branchOf(folder: string): string {
    const summary: GitRepositorySummary | null = this.summaries.summaryOf(folder)();
    return Object.isNull(summary) || summary.isUnread ? Resources.readingBranch : GitWorkspaceRow.branchOf(summary);
  }

  protected changesOf(folder: string): string | null {
    const summary: GitRepositorySummary | null = this.summaries.summaryOf(folder)();
    return Object.isNull(summary) || summary.files === 0 ? null : Resources.formatChangedFiles(summary.files);
  }

  protected labelOf(folder: string): string {
    return Resources.formatPickedRepository(this.nameOf(folder), this.hintOf(folder), this.branchOf(folder));
  }

  protected opened(): void {
    this.isOpen.set(true);
    void this.summaries.readMissingAsync(this.repositories());
  }

  protected choose(folder: string): void {
    this.roots()?.choose(folder);
    GitFolder.releaseFront();
  }
}
