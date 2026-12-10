/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitStatus } from "@noldova/git.protocol";

// A status StatusPages holds for its pages, whether it was read with line counts, and when a read or a page last used it.
export class HeldStatus {
  public readonly status: GitStatus;
  public readonly counted: boolean;
  public usedAt: number;

  public constructor(status: GitStatus, counted: boolean, usedAt: number) {
    this.status = status;
    this.counted = counted;
    this.usedAt = usedAt;
  }
}
