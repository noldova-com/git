/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { beforeEach, describe, test } from "vitest";

import { StepTimes } from "../../src/models/step-times.ts";

describe("StepTimes", () => {
  let now: number;
  let lines: string[];
  let label: string;
  let times: StepTimes;

  beforeEach(() => {
    now = 100;
    lines = [];
    label = "stage 1 file";
    times = new StepTimes(() => now, t => void lines.push(t), () => label);
  });

  test("answers what each step does and writes their times in one line, rounded, under the label they end with", async () => {
    const answers = [
      await times.timeAsync("read", () => {
        now += 4.6;
        return Promise.resolve("a");
      }),
      await times.timeAsync("write", () => {
        now += 2;
        return Promise.resolve("b");
      })
    ];
    label = "stage 2 files";

    times.write();

    assert.deepEqual([answers, lines], [["a", "b"], ["stage 2 files: read 5 ms, write 2 ms."]]);
  });

  test("counts a step that fails too, and passes its failure on", async () => {
    const failure = new Error("The step failed.");
    const step = times.timeAsync("read", () => {
      now += 3;
      return Promise.reject(failure);
    });

    await assert.rejects(step, failure);
    times.write();

    assert.deepEqual(lines, ["stage 1 file: read 3 ms."]);
  });

  test("writes nothing when no step ran", () => {
    times.write();

    assert.deepEqual(lines, []);
  });
});
