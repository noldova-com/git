/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { RefTarget } from "./ref-target.ts";

// The branch a switch goes to, and the remote branch's name when git makes a local one from it.
export class SwitchTarget {
  public readonly branch: RefTarget;
  public readonly tracked: string | null;

  public constructor(branch: RefTarget, tracked: string | null) {
    this.branch = branch;
    this.tracked = tracked;
  }

  public static areSame(one: SwitchTarget, other: SwitchTarget): boolean {
    return RefTarget.areSame(one.branch, other.branch);
  }
}
