/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { RefTarget } from "./ref-target.ts";

// A branch or tag a write changes, with the commit it was shown at, and for a tag its own object then, or null for a caller that showed none.
export class ChosenRef {
  public readonly ref: string;
  public readonly commit: string | null;
  public readonly object: string | null;
  // Whether the git command takes the object the ref names, and refuses a ref that names another.
  public readonly isGiven: boolean;

  public constructor(ref: string, commit: string | null, isGiven: boolean = false, object: string | null = null) {
    this.ref = ref;
    this.commit = commit;
    this.isGiven = isGiven;
    this.object = object;
  }

  public isAt(target: RefTarget | null): boolean {
    return (Object.isNull(this.commit) || target?.shown === this.commit) && (Object.isNull(this.object) || target?.id === this.object);
  }
}
