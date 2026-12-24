/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { StepLog } from "../../src/models/step-log.ts";

describe("StepLog", () => {
  test("starts each action's times apart, with its own clock and log", async () => {
    let now = 0;
    const lines: string[] = [];
    const log = new StepLog(() => now, t => void lines.push(t));
    const advance = (milliseconds: number) => (): Promise<void> => {
      now += milliseconds;
      return Promise.resolve();
    };
    const [stage, discard] = [log.start(() => "stage"), log.start(() => "discard")];

    await stage.timeAsync("index", advance(5));
    await discard.timeAsync("checkpoint", advance(7));
    discard.write();
    stage.write();

    assert.deepEqual(lines, ["discard: checkpoint 7 ms.", "stage: index 5 ms."]);
  });
});
