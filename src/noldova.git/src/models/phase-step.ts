/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ClonePhase } from "@noldova/git.protocol";

export class PhaseStep {
  public readonly phase: ClonePhase;
  public readonly percent: number;
  public readonly at: number;

  public constructor(phase: ClonePhase, percent: number, at: number) {
    this.phase = phase;
    this.percent = percent;
    this.at = at;
  }
}
