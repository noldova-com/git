/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, inject, Injectable, type Signal, signal, type WritableSignal } from "@angular/core";
import type { SettingRegistry } from "@noldova/code.editor";
import { DiffEditorRegistries, DiffEditorSettings } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";

import { GitWindowStorage } from "./git-window-storage.ts";

// Whether every diff shows whitespace changes at the start and end of lines, as the person last chose in any window of the app.
@Injectable({ providedIn: "root" })
export class GitDiffWhitespace {
  private static readonly KEY: string = "git.diffShowsWhitespace";
  private readonly settings: SettingRegistry = inject(DiffEditorRegistries).registries.settings;
  private readonly chosen: WritableSignal<boolean> = signal(GitDiffWhitespace.read());

  public readonly isShown: Signal<boolean> = this.chosen.asReadonly();

  public constructor() {
    this.apply();
    inject(DestroyRef).onDestroy(GitWindowStorage.follow(GitDiffWhitespace.KEY, () => {
      this.chosen.set(GitDiffWhitespace.read());
      this.apply();
    }));
  }

  public toggle(): void {
    this.chosen.update(t => !t);
    GitWindowStorage.write(GitDiffWhitespace.KEY, [this.chosen()]);
    this.apply();
  }

  private static read(): boolean {
    return GitWindowStorage.readArray(GitDiffWhitespace.KEY)[0] === true;
  }

  private apply(): void {
    this.settings.setUserValues({ [DiffEditorSettings.showWhitespaceChanges.id]: this.chosen() });
  }
}
