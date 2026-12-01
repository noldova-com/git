/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, effect, inject, input, type InputSignal, type Signal, untracked } from "@angular/core";
import { type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";

import type { GitCommitView } from "../../models/git-commit-view.ts";
import { Resources } from "../../../resources.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";
import { GitViewing } from "../../services/git-viewing.ts";
import { GitCommitDetailComponent } from "../git-commit-detail/git-commit-detail.component.ts";

@Component({
  selector: "nol-git-commit-document",
  imports: [GitCommitDetailComponent],
  providers: [GitViewStateService],
  templateUrl: "./git-commit-document.component.html",
  styleUrl: "./git-commit-document.component.css"
})
export class GitCommitDocumentComponent {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  protected readonly resources: typeof Resources = Resources;
  public readonly instance: InputSignal<string> = input.required<string>();
  protected readonly shown: Signal<GitCommitView | null> = computed(() => GitViewing.commitOf(this.instance()));

  public constructor() {
    effect(() => {
      const folder: string = this.instance();
      const view: GitCommitView | null = this.shown();
      const title: string = Resources.formatCommitDocumentTitle(folder, Object.isNull(view) ? null : view.commit.commit.id);
      untracked(() => this.context.updateDocument(Resources.commitDocumentName, folder, { title }));
    });
  }
}
