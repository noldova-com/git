/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FocusOrigin } from "@angular/cdk/a11y";
import { afterNextRender, Component, ErrorHandler, inject, Injector, type Signal, signal, viewChild, type WritableSignal } from "@angular/core";
import { TimeFormatService } from "@noldova/desktop.window";
import { type GitJournalEntry, UndoMode } from "@noldova/git.protocol";
import { IconButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective, TooltipDirective } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

@Component({
  selector: "nol-git-undo-menu",
  imports: [IconButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective, TooltipDirective],
  templateUrl: "./git-undo-menu.component.html"
})
export class GitUndoMenuComponent {
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly injector: Injector = inject(Injector);
  private readonly trigger: Signal<MenuTriggerDirective> = viewChild.required(MenuTriggerDirective);

  protected readonly resources: typeof Resources = Resources;
  protected readonly state: GitViewStateService = inject(GitViewStateService);
  protected readonly isReading: WritableSignal<boolean> = signal(false);

  protected read(event: MouseEvent): void {
    const origin: FocusOrigin = event.detail === 0 ? "keyboard" : "mouse";
    this.isReading.set(true);
    this.state.readRecentActionsAsync().catch((error: unknown) => this.errors.handleError(error)).finally(() => this.showRead(origin));
  }

  protected labelOf(entry: GitJournalEntry): string {
    return Resources.formatRecentAction(entry.method, entry.branch);
  }

  protected timeOf(entry: GitJournalEntry): string {
    return this.dates.shortDateTime(entry.at);
  }

  protected canUndo(entry: GitJournalEntry): boolean {
    return entry.undo !== UndoMode.None;
  }

  protected undo(entry: GitJournalEntry): void {
    void this.state.undoEntryAsync(entry);
  }

  private showRead(origin: FocusOrigin): void {
    this.isReading.set(false);
    afterNextRender({ write: () => this.focusFirstAction(origin) }, { injector: this.injector });
  }

  private focusFirstAction(origin: FocusOrigin): void {
    const trigger: MenuTriggerDirective = this.trigger();
    if (trigger.isOpen())
      trigger.openFocusing(origin);
  }
}
