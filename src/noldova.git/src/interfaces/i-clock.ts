/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Tells the time and runs a callback after a delay, so a model that lets things go when idle can be driven by a test's own clock.
export interface IClock {
  now(): number;
  // Runs the callback once after the delay, without keeping the process alive for it; the answer cancels it.
  after(milliseconds: number, run: () => void): () => void;
}
