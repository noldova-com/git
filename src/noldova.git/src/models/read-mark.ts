/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// Where a worktree's watch stood when a status read began: the module's writes and the changes the watch had noticed by then.
export class ReadMark {
  public readonly generation: number;
  public readonly noticed: number;

  public constructor(generation: number, noticed: number) {
    this.generation = generation;
    this.noticed = noticed;
  }
}
