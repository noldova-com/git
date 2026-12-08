/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LoopTurns {
  // Resolves once the event loop has run what was already queued, such as the promises a step just settled.
  public static nextAsync(): Promise<void> {
    return new Promise(resolve => setImmediate(resolve));
  }
}
