/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, inject, Injectable, type Signal, signal, type WritableSignal } from "@angular/core";

import { GitWindowStorage } from "./git-window-storage.ts";

// Whether every diff document wraps its long lines, as the person last chose in any window of the app.
@Injectable({ providedIn: "root" })
export class GitDiffWrap {
  private static readonly KEY: string = "git.diffWrapsLines";
  private readonly chosen: WritableSignal<boolean> = signal(GitDiffWrap.read());

  public readonly isOn: Signal<boolean> = this.chosen.asReadonly();

  public constructor() {
    inject(DestroyRef).onDestroy(GitWindowStorage.follow(GitDiffWrap.KEY, () => this.chosen.set(GitDiffWrap.read())));
  }

  public toggle(): void {
    this.chosen.update(t => !t);
    GitWindowStorage.write(GitDiffWrap.KEY, [this.chosen()]);
  }

  private static read(): boolean {
    return GitWindowStorage.readArray(GitDiffWrap.KEY)[0] === true;
  }
}
