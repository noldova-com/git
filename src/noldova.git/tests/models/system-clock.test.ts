/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, describe, test, vi } from "vitest";

import { SystemClock } from "../../src/models/system-clock.ts";

describe("SystemClock", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("tells the wall time, runs a callback after its delay on a timer that doesn't keep the process alive, and runs none once cancelled", async () => {
    const clock = new SystemClock();
    const timers = vi.spyOn(globalThis, "setTimeout");
    const before = Date.now();
    const now = clock.now();
    const ran: string[] = [];

    clock.after(1, () => ran.push("kept"));
    const cancel = clock.after(1, () => ran.push("cancelled"));
    cancel();
    const refs = timers.mock.results.map(t => (t.value as NodeJS.Timeout).hasRef());
    await delay(20);

    assert.deepEqual([now >= before && now <= Date.now(), refs, ran], [true, [false, false], ["kept"]]);
  });
});
