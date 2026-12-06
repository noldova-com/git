/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class GitAppFolder {
  public readonly inFront: boolean;
  public readonly folder: string | null;

  public constructor(inFront: boolean, folder: string | null) {
    this.inFront = inFront;
    this.folder = folder;
  }
}
