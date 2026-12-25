/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, DestroyRef, ElementRef, inject, input, type InputSignal, output, type OutputEmitterRef, type Signal, viewChild } from "@angular/core";
import "@noldova/context.core";
import type { HostRunDetail, HostRunJob, RunActionRequest } from "@noldova/git.hosting.protocol";
import { ButtonComponent, ButtonVariant, DialogService, MenuComponent, MenuItemComponent, MenuTriggerDirective, OverlayAlignment } from "@noldova/ui.components.angular";

import { RunQuestion } from "../../models/run-question.ts";
import { Resources } from "../../../resources.ts";
import { GitHubRunQuestionComponent } from "../github-run-question/github-run-question.component.ts";

@Component({
  selector: "nol-git-github-run-actions",
  templateUrl: "./github-run-actions.component.html",
  styleUrl: "./github-run-actions.component.css",
  imports: [ButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective]
})
export class GitHubRunActionsComponent {
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly button: Signal<ElementRef<HTMLElement>> = viewChild.required<ButtonComponent, ElementRef<HTMLElement>>(ButtonComponent, { read: ElementRef });
  private closeQuestion: () => void = () => undefined;

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly end: OverlayAlignment = OverlayAlignment.End;
  protected readonly isEnded: Signal<boolean> = computed(() => !Object.isNull(this.detail().run.finishedAt));
  protected readonly reruns: Signal<readonly RunQuestion[]> = computed(() => RunQuestion.rerunsOf(this.detail(), this.job()));

  public readonly detail: InputSignal<HostRunDetail> = input.required<HostRunDetail>();
  public readonly job: InputSignal<HostRunJob | null> = input.required<HostRunJob | null>();
  public readonly busy: InputSignal<boolean> = input.required<boolean>();
  public readonly asked: OutputEmitterRef<RunActionRequest> = output<RunActionRequest>();

  public constructor() {
    inject(DestroyRef).onDestroy(() => this.closeQuestion());
  }

  protected press(): void {
    if (!this.isEnded())
      this.ask(RunQuestion.cancelOf(this.detail()));
  }

  protected ask(question: RunQuestion): void {
    const dialog = this.dialogs.open(GitHubRunQuestionComponent, Resources.keepSelector, this.button().nativeElement);
    this.closeQuestion = () => dialog.close();
    dialog.componentRef?.setInput(Resources.questionInput, question);
    dialog.componentInstance?.answered.subscribe(isSent => {
      dialog.close();
      if (isSent)
        this.asked.emit(question.request);
    });
  }
}
