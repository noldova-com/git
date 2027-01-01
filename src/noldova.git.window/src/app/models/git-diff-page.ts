/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";

import type { GitDiffPicture } from "./git-diff-picture.ts";
import type { GitDiffTarget } from "./git-diff-target.ts";

export class GitDiffPage {
  public readonly target: Signal<GitDiffTarget>;
  public readonly active: Signal<boolean>;
  public readonly picture: () => GitDiffPicture | null;
  public readonly canCloseAsync: () => Promise<boolean>;

  public constructor(target: Signal<GitDiffTarget>, active: Signal<boolean>, picture: () => GitDiffPicture | null, canCloseAsync: () => Promise<boolean>) {
    this.target = target;
    this.active = active;
    this.picture = picture;
    this.canCloseAsync = canCloseAsync;
  }
}
