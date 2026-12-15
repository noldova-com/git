/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { RelayTimers } from "../../src/services/relay-timers.ts";

describe("RelayTimers", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs a call once after its delay, and never once it's stopped", () => {
    const timers: RelayTimers = new RelayTimers();
    const ran: string[] = [];

    timers.start(1_000, () => ran.push("kept"));
    const stop: () => void = timers.start(1_000, () => ran.push("stopped"));
    stop();
    vi.advanceTimersByTime(999);
    const early: readonly string[] = [...ran];
    vi.advanceTimersByTime(5_000);

    assert.deepEqual([early, ran], [[], ["kept"]]);
  });

  it("answers the platform's random number", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.25);

    assert.equal(new RelayTimers().random(), 0.25);
  });
});
