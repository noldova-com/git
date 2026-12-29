/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, DestroyRef, ErrorHandler, inject, input, type InputSignal, linkedSignal, output, type OutputEmitterRef, type WritableSignal } from "@angular/core";

import "@noldova/context.core";
import { type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";
import { ButtonComponent, ButtonVariant } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitContentLoad } from "../../models/git-content-load.ts";
import type { GitMissingContent } from "../../models/git-missing-content.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

// Stands in place of a diff whose contents a partial clone left out, and loads them once the person asks.
@Component({
  selector: "nol-git-content-missing",
  imports: [ButtonComponent],
  templateUrl: "./git-content-missing.component.html",
  styleUrl: "./git-content-missing.component.css"
})
export class GitContentMissingComponent {
  private readonly client: GitRuntimeClient = new GitRuntimeClient(inject<IWindowPartContext>(WindowPartTokens.context));
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly destroy: DestroyRef = inject(DestroyRef);

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;

  public readonly content: InputSignal<GitMissingContent> = input.required<GitMissingContent>();
  public readonly loaded: OutputEmitterRef<void> = output<void>();

  // Belongs to the diff it was asked for: another one starts afresh.
  protected readonly load: WritableSignal<GitContentLoad> = linkedSignal<GitMissingContent, GitContentLoad>({
    source: this.content, computation: () => GitContentLoad.none
  });

  protected async loadAsync(): Promise<void> {
    const running: GitContentLoad = new GitContentLoad(true, null);
    this.load.set(running);
    let ended: GitContentLoad = GitContentLoad.none;
    let isLoaded: boolean = false;
    try {
      await this.client.loadDiffAsync(this.content());
      isLoaded = true;
    }
    catch (error) {
      if (GitRuntimeClient.isFailure(error))
        ended = new GitContentLoad(false, GitViewStateService.messageOf(error));
      else
        this.errors.handleError(error);
    }
    if (this.destroy.destroyed || this.load() !== running)
      return;
    this.load.set(ended);
    if (isLoaded)
      this.loaded.emit();
  }
}
