/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";

import type { GitPart } from "../enums/git-part.ts";

export class GitViewOptions {
  public static readonly showsBranch: WritableSignal<boolean> = signal(true);
  public static readonly showsAiFeatures: WritableSignal<boolean> = signal(false);
  public static readonly parts: WritableSignal<readonly GitPart[] | null> = signal(null);

  public static takes(part: GitPart): boolean {
    const parts: readonly GitPart[] | null = GitViewOptions.parts();
    return Object.isNull(parts) || parts.includes(part);
  }
}
