/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, input, type InputSignal, output, type OutputEmitterRef } from "@angular/core";
import { ButtonComponent, ButtonVariant, DialogComponent } from "@noldova/ui.components.angular";

import type { RunQuestion } from "../../models/run-question.ts";

@Component({
  selector: "nol-git-github-run-question",
  imports: [ButtonComponent, DialogComponent],
  templateUrl: "./github-run-question.component.html",
  styleUrl: "./github-run-question.component.css"
})
export class GitHubRunQuestionComponent {
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;

  public readonly question: InputSignal<RunQuestion> = input.required<RunQuestion>();
  public readonly answered: OutputEmitterRef<boolean> = output<boolean>();
}
