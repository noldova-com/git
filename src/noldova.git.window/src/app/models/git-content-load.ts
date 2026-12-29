/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// How the load of a diff's missing contents stands: running, or ended with why it failed.
export class GitContentLoad {
  public static readonly none: GitContentLoad = new GitContentLoad(false, null);

  public readonly isRunning: boolean;
  public readonly failure: string | null;

  public constructor(isRunning: boolean, failure: string | null) {
    this.isRunning = isRunning;
    this.failure = failure;
  }
}
