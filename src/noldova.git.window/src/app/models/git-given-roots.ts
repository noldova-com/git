/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";
import "@noldova/context.core";

// An app's roots as its signal gives them, or what the signal threw, so what reads them for a title or a list goes on and only the folder's read fails.
export class GitGivenRoots {
  public readonly roots: readonly string[];
  public readonly failure: { readonly thrown: unknown } | null;

  private constructor(roots: readonly string[], failure: { readonly thrown: unknown } | null) {
    this.roots = roots;
    this.failure = failure;
  }

  public static read(roots: Signal<readonly string[]>): GitGivenRoots {
    try {
      return new GitGivenRoots(roots(), null);
    }
    catch (thrown) {
      return new GitGivenRoots([], { thrown });
    }
  }

  public throwFailure(): void {
    if (!Object.isNull(this.failure))
      throw this.failure.thrown;
  }
}
