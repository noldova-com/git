/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, inject, type Signal, untracked } from "@angular/core";

import { Resources } from "../../resources.ts";

export class SteadyRefresh {
  private readonly isShown: Signal<boolean>;
  private readonly read: () => void;
  private timer: ReturnType<typeof setTimeout>;
  private isDue: boolean = false;

  private constructor(isShown: Signal<boolean>, read: () => void) {
    this.isShown = isShown;
    this.read = read;
    this.timer = this.start();
    const focused = (): void => this.wait();
    window.addEventListener("focus", focused);
    effect(() => {
      if (this.isShown())
        untracked(() => this.readDue());
    });
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener("focus", focused);
      clearTimeout(this.timer);
    });
  }

  public static follow(isShown: Signal<boolean>, read: () => void): void {
    new SteadyRefresh(isShown, read);
  }

  private start(): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      this.isDue = true;
      if (this.isShown())
        this.readDue();
    }, Resources.steadyRefreshInterval);
  }

  private wait(): void {
    clearTimeout(this.timer);
    this.isDue = false;
    this.timer = this.start();
  }

  private readDue(): void {
    if (!this.isDue || !document.hasFocus())
      return;
    this.wait();
    this.read();
  }
}
