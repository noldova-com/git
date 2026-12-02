/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface IWriteCheckpoint {
  readonly id: string;
  readonly paths: readonly string[];
  readonly applied: ReadonlyMap<string, string | null> | null;
}
