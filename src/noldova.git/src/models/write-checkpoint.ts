/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";

export class WriteCheckpoint implements IWriteCheckpoint {
  public readonly id: string;
  public readonly paths: readonly string[];

  public constructor(id: string, paths: readonly string[]) {
    this.id = id;
    this.paths = paths;
  }
}
