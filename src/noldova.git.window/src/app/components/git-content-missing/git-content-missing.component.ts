/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, effect, ErrorHandler, inject, input, type InputSignal, linkedSignal, output, type OutputEmitterRef, type Signal, type WritableSignal } from "@angular/core";

import "@noldova/context.core";
import { type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";
import { ButtonComponent, ButtonVariant } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitContentLoad } from "../../models/git-content-load.ts";
import type { GitMissingContent } from "../../models/git-missing-content.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

// Stands in place of a diff whose contents a partial clone left out, and loads them once the person asks.
@Component({
  selector: "nol-git-content-missing",
  imports: [ButtonComponent, GitShowDetailsComponent],
  templateUrl: "./git-content-missing.component.html",
  styleUrl: "./git-content-missing.component.css"
})
export class GitContentMissingComponent {
  private readonly client: GitRuntimeClient = new GitRuntimeClient(inject<IWindowPartContext>(WindowPartTokens.context));
  private readonly errors: ErrorHandler = inject(ErrorHandler);

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;

  public readonly content: InputSignal<GitMissingContent> = input.required<GitMissingContent>();
  public readonly loaded: OutputEmitterRef<void> = output<void>();

  // The diff offered, the same one also after the view that shows it read it again.
  private readonly offered: Signal<GitMissingContent> = computed(() => this.content(), { equal: (a, b) => a.equals(b) });
  private stop: AbortController = new AbortController();

  // Belongs to the diff it was asked for: another one starts afresh.
  protected readonly load: WritableSignal<GitContentLoad> = linkedSignal<GitMissingContent, GitContentLoad>({
    source: this.offered, computation: () => GitContentLoad.none
  });

  public constructor() {
    // A load ends with its offer: once another diff is offered or the view goes.
    effect(onCleanup => {
      this.offered();
      onCleanup(() => this.stop.abort());
    });
  }

  protected async loadAsync(): Promise<void> {
    const running: GitContentLoad = new GitContentLoad(true, null);
    const stop: AbortController = new AbortController();
    this.stop = stop;
    this.load.set(running);
    let ended: GitContentLoad = GitContentLoad.none;
    let isLoaded: boolean = false;
    try {
      await this.client.loadDiffAsync(this.offered(), stop.signal);
      isLoaded = true;
    }
    catch (error) {
      if (stop.signal.aborted)
        return;
      if (GitRuntimeClient.isFailure(error))
        ended = new GitContentLoad(false, GitShownFailure.of(error, this.offered().folder));
      else
        this.errors.handleError(error);
    }
    if (stop.signal.aborted || this.load() !== running)
      return;
    this.load.set(ended);
    if (isLoaded)
      this.loaded.emit();
  }
}
