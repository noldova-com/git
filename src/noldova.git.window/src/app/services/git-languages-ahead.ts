/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, inject, Injectable, type Signal } from "@angular/core";
import "@noldova/context.core";
import type { ILanguageDefinition } from "@noldova/code.editor";

import { GitCodeColors } from "./git-code-colors.ts";

// Prepares the languages of the listed files before one opens, one after another and each only once.
// The person's own work goes first: a language starts only while the page is idle, and none does while a file opens.
@Injectable({ providedIn: "root" })
export class GitLanguagesAhead {
  private readonly colors: GitCodeColors = inject(GitCodeColors);
  private readonly waiting: Set<string> = new Set<string>();
  private readonly asked: Set<string> = new Set<string>();
  private holds: number = 0;
  private isUnderWay: boolean = false;

  public constructor() {
    inject(DestroyRef).onDestroy(() => this.waiting.clear());
  }

  public prepare(paths: readonly string[]): void {
    paths.forEach(t => this.waiting.add(t));
    this.goOn();
  }

  // Starts no other language while a file opens; called where Angular can inject, and over with the caller.
  public holdWhile(opening: Signal<boolean>): void {
    effect(onCleanup => {
      if (!opening())
        return;
      this.holds++;
      onCleanup(() => {
        this.holds--;
        this.goOn();
      });
    });
  }

  private goOn(): void {
    if (this.isUnderWay || this.holds > 0 || this.waiting.size === 0)
      return;
    this.isUnderWay = true;
    requestIdleCallback(t => void this.prepareNextAsync(t));
  }

  private async prepareNextAsync(idle: IdleDeadline): Promise<void> {
    const language: ILanguageDefinition | null = this.holds > 0 ? null : this.nextLanguage(idle);
    if (!Object.isNull(language))
      await this.colors.prepareAsync(language);
    this.isUnderWay = false;
    this.goOn();
  }

  // A long list is looked through in several idle moments.
  private nextLanguage(idle: IdleDeadline): ILanguageDefinition | null {
    for (const path of this.waiting) {
      if (idle.timeRemaining() <= 0)
        return null;
      this.waiting.delete(path);
      const language: ILanguageDefinition | null = this.colors.definitionOf(path);
      if (!Object.isNull(language) && !this.asked.has(language.id)) {
        this.asked.add(language.id);
        return language;
      }
    }

    return null;
  }
}
