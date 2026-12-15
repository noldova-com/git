/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, type EffectRef, EnvironmentInjector, ErrorHandler, inject, type Signal, untracked } from "@angular/core";
import { WindowPartTokens } from "@noldova/desktop.window";

import type { GitFollowedList } from "../models/git-followed-list.ts";

export class GitFollowedLists {
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly injector: EnvironmentInjector = inject(EnvironmentInjector);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  private readonly isShown: Signal<boolean> = inject(WindowPartTokens.shown);
  private readonly followed: Map<string, GitFollowedList> = new Map();
  private readonly shownLists: () => readonly GitFollowedList[];

  public constructor(shownLists: () => readonly GitFollowedList[]) {
    this.shownLists = shownLists;
  }

  public start(): void {
    const following: EffectRef = effect(() => {
      const lists: readonly GitFollowedList[] = this.isShown() ? this.shownLists() : [];
      untracked(() => this.followOnly(lists));
    }, { injector: this.injector });
    this.destroyRef.onDestroy(() => {
      following.destroy();
      this.followOnly([]);
    });
  }

  private followOnly(lists: readonly GitFollowedList[]): void {
    const wanted: ReadonlyMap<string, GitFollowedList> = new Map(lists.map(t => [t.key, t]));
    for (const [key, list] of [...this.followed])
      if (wanted.get(key)?.host !== list.host) {
        this.followed.delete(key);
        this.attempt(() => list.leave());
      }
    for (const [key, list] of wanted)
      if (!this.followed.has(key)) {
        this.followed.set(key, list);
        this.attempt(() => list.start());
      }
  }

  private attempt(run: () => void): void {
    try {
      run();
    }
    catch (error) {
      this.errors.handleError(error);
    }
  }
}
