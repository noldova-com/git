/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { Component, inject, input, type InputSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";
import { ButtonComponent, ButtonSize, ButtonVariant } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitCommandLogs } from "../../services/git-command-logs.ts";
import type { GitShownFailure } from "../../services/git-shown-failure.ts";

// Stands beside a failure shown in the window, and opens the command log at the git command that failed, when there is one to show.
@Component({
  selector: "nol-git-show-details",
  imports: [ButtonComponent],
  templateUrl: "./git-show-details.component.html",
  styleUrl: "./git-show-details.component.css"
})
export class GitShowDetailsComponent {
  private readonly context: IWindowPartContext = inject<IWindowPartContext>(WindowPartTokens.context);

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;

  public readonly failure: InputSignal<GitShownFailure> = input.required<GitShownFailure>();
  public readonly size: InputSignal<ButtonSize> = input<ButtonSize>(ButtonSize.Compact);

  protected show(folder: string, commandId: string): void {
    GitCommandLogs.openAt(this.context, folder, commandId);
  }
}
