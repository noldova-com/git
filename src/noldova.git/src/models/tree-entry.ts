/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class TreeEntry {
  public readonly mode: string;
  public readonly id: string;

  public constructor(mode: string, id: string) {
    this.mode = mode;
    this.id = id;
  }
}
