/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { RefTarget } from "./ref-target.ts";

// A branch or tag a write changes, with the commit it was shown at, or null for a caller that showed none.
export class ChosenRef {
  public readonly ref: string;
  public readonly commit: string | null;
  // Whether the git command takes the object the ref names, and refuses a ref that names another.
  public readonly isGiven: boolean;

  public constructor(ref: string, commit: string | null, isGiven: boolean = false) {
    this.ref = ref;
    this.commit = commit;
    this.isGiven = isGiven;
  }

  public isAt(target: RefTarget | null): boolean {
    return Object.isNull(this.commit) || target?.shown === this.commit;
  }
}
