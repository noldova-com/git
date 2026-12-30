/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, inject, input, type InputSignal, type Signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import "@noldova/context.core";
import type { GitCommitSigning, GitOperation, GitStatus } from "@noldova/git.protocol";
import { ButtonComponent, ButtonVariant, TextFieldComponent, TooltipDirective } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitRepositoryHints } from "../../models/git-repository-hints.ts";
import { GitFolder } from "../../services/git-folder.ts";
import { GitRecentRepositories } from "../../services/git-recent-repositories.ts";
import { GitViewOptions } from "../../services/git-view-options.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

@Component({
  selector: "nol-git-commit-card",
  imports: [ButtonComponent, FormsModule, TextFieldComponent, TooltipDirective],
  templateUrl: "./git-commit-card.component.html",
  styleUrl: "./git-commit-card.component.css"
})
export class GitCommitCardComponent {
  private static ids: number = 0;

  protected readonly resources: typeof Resources = Resources;
  protected readonly showsAiFeatures: Signal<boolean> = GitViewOptions.showsAiFeatures;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly state: GitViewStateService = inject(GitViewStateService);
  protected readonly placeholder: Signal<string> = computed(() => this.status().operation?.message ?? Resources.messagePlaceholder);
  protected readonly canAmend: Signal<boolean> = this.state.canAmend;
  protected readonly amendTitle: Signal<string> = computed(() => this.canAmend() || this.state.amending() ? Resources.amendTitle : Resources.amendPushedTitle);
  protected readonly label: Signal<string> = computed(() => {
    const operation: GitOperation | null = this.status().operation;
    if (this.state.amending())
      return Resources.amendCommitLabel;
    if (!Object.isNull(operation))
      return Resources.commitOperationLabels[operation.kind];
    return this.state.staged() > 0 ? Resources.formatCommit(this.state.staged()) : Resources.commitLabel;
  });
  protected readonly hint: Signal<string | null> = computed(() => {
    const operation: GitOperation | null = this.status().operation;
    if (!Object.isNull(operation) && this.state.conflicts() > 0)
      return Resources.formatConflictHint(this.state.conflicts(), operation.kind);
    const emptied: GitOperation | null = this.state.emptied();
    return Object.isNull(emptied) ? null : Resources.emptiedHints[emptied.kind];
  });
  protected readonly message: Signal<string> = this.state.commitMessage;
  protected readonly canCommit: Signal<boolean> = this.state.canCommit;

  protected readonly canPush: Signal<boolean> = computed(() => !this.state.amending() && Object.isNull(this.status().operation) && !Object.isNull(this.status().upstream));

  protected readonly signingNote: Signal<string | null> = computed(() => {
    const signing: GitCommitSigning | null = this.state.commitSigning();
    return signing?.signs === true && !Object.isNull(signing.format) ? Resources.signingNotes[signing.format] : null;
  });

  protected readonly repositoryId: string = `nol-git-commit-repository-${++GitCommitCardComponent.ids}`;
  // The repository the commit goes to, named once the person has more than one, with the folder above it when another has the same name.
  protected readonly repository: Signal<string | null> = computed(() => {
    const folder: string | null = this.state.folder();
    const known: readonly string[] = GitFolder.known();
    if (Object.isNull(folder) || known.every(t => t === folder))
      return null;

    return GitRepositoryHints.of([...new Set([folder, ...known])]).get(folder) ?? GitRecentRepositories.nameOf(folder);
  });

  public readonly status: InputSignal<GitStatus> = input.required<GitStatus>();

  protected toggleAmend(checked: boolean): void {
    void this.state.setAmendingAsync(checked);
  }

  protected commit(): void {
    void this.state.commitAsync(this.message());
  }

  protected commitAndPush(): void {
    void this.state.commitAndPushAsync(this.message());
  }
}
