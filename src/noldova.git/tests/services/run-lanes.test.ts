/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test, vi } from "vitest";

import { RunYieldedException } from "../../src/exceptions/run-yielded.exception.ts";
import { RunLanes } from "../../src/services/run-lanes.ts";

describe("RunLanes", () => {
  const untilStopped = (signal: AbortSignal | undefined): Promise<never> => new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

  test("runs one lane's work one at a time, in order, also after one fails, and another lane's beside it", async () => {
    const lanes = new RunLanes();
    const events: string[] = [];
    const gate = Promise.withResolvers<void>();

    const first = lanes.runAsync("a", false, undefined, async () => {
      events.push("first");
      await gate.promise;
      throw new Error("First failed.");
    });
    const second = lanes.runAsync("a", false, undefined, async () => events.push("second"));
    await lanes.runAsync("b", false, undefined, async () => events.push("other lane"));
    const before = [...events];
    gate.resolve();
    await assert.rejects(first, { message: "First failed." });
    await second;

    assert.deepEqual([before, events], [["first", "other lane"], ["first", "other lane", "second"]]);
  });

  test("stops yielding work, running or waiting, for other work in its lane, but not in another lane", async () => {
    const lanes = new RunLanes();
    const events: string[] = [];
    const running = lanes.runAsync("a", true, undefined, async signal => {
      events.push("check");
      return await untilStopped(signal);
    });
    const waiting = lanes.runAsync("a", true, undefined, async () => events.push("waiting check"));
    const gate = Promise.withResolvers<string>();
    const elsewhere = lanes.runAsync("b", true, undefined, () => gate.promise);
    const settled = Promise.allSettled([running, waiting]);
    await vi.waitFor(() => assert.deepEqual(events, ["check"]));

    assert.equal(await lanes.runAsync("a", false, undefined, async () => "read"), "read");
    gate.resolve("kept");

    assert.deepEqual((await settled).map(t => t.status === "rejected" && t.reason instanceof RunYieldedException), [true, true]);
    assert.deepEqual([events, await elsewhere], [["check"], "kept"]);
    assert.equal(await lanes.runAsync("a", true, undefined, async () => "next check"), "next check");
  });

  test("stops yielding work while it prepares, as other work in its lane starts to prepare and as that one is ready", async () => {
    const lanes = new RunLanes();
    const events: string[] = [];
    const ready = Promise.withResolvers<string>();
    const check = lanes.runPreparedAsync("a", true, undefined, untilStopped, async () => events.push("check"));
    const read = lanes.runPreparedAsync("a", false, undefined, () => ready.promise, async t => events.push(t));

    await assert.rejects(check, RunYieldedException);
    const late = lanes.runPreparedAsync("a", true, undefined, untilStopped, async () => events.push("late check"));
    ready.resolve("read");
    await assert.rejects(late, RunYieldedException);
    await read;

    assert.deepEqual(events, ["read"]);
  });

  test("lets no yielding work stop other work, and stops each by its own signal", async () => {
    const lanes = new RunLanes();
    const gate = Promise.withResolvers<string>();
    const read = lanes.runAsync("a", false, undefined, () => gate.promise);
    const stop = new AbortController();
    const late = lanes.runAsync("a", false, stop.signal, async () => "late");
    const check = lanes.runAsync("a", true, stop.signal, async () => "check");
    const settled = Promise.allSettled([late, check]);

    stop.abort(new Error("Unwatched."));
    gate.resolve("read");

    assert.equal(await read, "read");
    assert.deepEqual((await settled).map(t => t.status === "rejected" && String(t.reason)), ["Error: Unwatched.", "Error: Unwatched."]);
  });
});
