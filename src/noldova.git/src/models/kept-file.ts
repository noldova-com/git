/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A file in the folder of a save's old content.
export class KeptFile {
  public readonly file: string;
  // Whether it holds exactly the old content the app kept.
  public readonly isOld: boolean;
  // Whether the working tree's file it stands for holds its new or its old content whole.
  public readonly isTargetWhole: boolean;

  public constructor(file: string, isOld: boolean, isTargetWhole: boolean) {
    this.file = file;
    this.isOld = isOld;
    this.isTargetWhole = isTargetWhole;
  }
}
