/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FocusMonitor, type FocusOrigin } from "@angular/cdk/a11y";
import { DestroyRef, Directive, ElementRef, inject, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { Subscription } from "rxjs";

import { Resources } from "../../../resources.ts";

@Directive({
  selector: "[nolGitKeyboardRow]",
  host: { "[class.keyboard-focused]": "isKeyboardFocused()" }
})
export class GitKeyboardRowDirective {
  protected readonly isKeyboardFocused: WritableSignal<boolean> = signal(false);

  public constructor() {
    const element: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const monitor: FocusMonitor = inject(FocusMonitor);
    const focus: Subscription = monitor.monitor(element, true).subscribe((origin: FocusOrigin) =>
      this.isKeyboardFocused.set(origin === Resources.keyboardFocusOrigin && !Object.isNull(element.querySelector(Resources.rowButtonFocusedSelector))));
    inject(DestroyRef).onDestroy(() => {
      focus.unsubscribe();
      monitor.stopMonitoring(element);
    });
  }
}
