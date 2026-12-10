/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitStatus } from "@noldova/git.protocol";

export class NoPullCase {
  public readonly name: string;
  public readonly status: GitStatus;

  public constructor(name: string, status: GitStatus) {
    this.name = name;
    this.status = status;
  }
}
