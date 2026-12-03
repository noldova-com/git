/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// An undo the Git view sent and that hasn't ended: the progress id its Cancel names, and whether it has started writing, after which Cancel no longer stops it.
export class GitRunningUndo {
  public readonly progress: string;
  public readonly isWriting: boolean;

  public constructor(progress: string, isWriting: boolean) {
    this.progress = progress;
    this.isWriting = isWriting;
  }
}
