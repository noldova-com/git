/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ClonePhase } from "@noldova/git.protocol";

import { PhaseStep } from "../../src/models/phase-step.ts";

describe("PhaseStep", () => {
  test("keeps the phase, how far it is and when it was there", () => {
    const step = new PhaseStep(ClonePhase.Receiving, 40, 1200);

    assert.deepEqual([step.phase, step.percent, step.at], [ClonePhase.Receiving, 40, 1200]);
  });
});
