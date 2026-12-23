/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class QueuedStep {
  public readonly isUrgent: () => boolean;
  public readonly runAsync: () => Promise<void>;

  public constructor(isUrgent: () => boolean, runAsync: () => Promise<void>) {
    this.isUrgent = isUrgent;
    this.runAsync = runAsync;
  }
}
