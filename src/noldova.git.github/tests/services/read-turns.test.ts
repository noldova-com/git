/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { strict as assert } from "node:assert";

import { describe, it } from "vitest";

import { ReadTurns } from "../../src/services/read-turns.ts";

const signal: AbortSignal = new AbortController().signal;

describe("ReadTurns", () => {
  it("runs as many reads at once as its limit, and gives a finished or failed read's turn to the one that waited longest", async () => {
    const turns = new ReadTurns(2);
    const started: number[] = [];
    const reads = [0, 1, 2, 3].map(() => Promise.withResolvers<string>());
    const results = Promise.allSettled(reads.map((read, index) => turns.takeAsync(false, signal, () => {
      started.push(index);
      return read.promise;
    })));

    const first = [...started];
    reads[1]?.reject(new RangeError("Refused."));
    await Promise.allSettled([reads[1]?.promise]);
    await new Promise(resolve => setImmediate(resolve));
    const second = [...started];
    for (const read of reads)
      read.resolve("read");
    const settled = await results;

    assert.deepEqual([first, second, started], [[0, 1], [0, 1, 2], [0, 1, 2, 3]]);
    assert.deepEqual(settled.map(t => t.status), ["fulfilled", "rejected", "fulfilled", "fulfilled"]);
  });

  it("gives the next turn to an urgent read before those that waited longer", async () => {
    const turns = new ReadTurns(1);
    const started: string[] = [];
    const read = (name: string, isUrgent: boolean): Promise<void> => turns.takeAsync(isUrgent, signal, () => {
      started.push(name);
      return Promise.resolve();
    });

    await Promise.all([read("running", false), read("timer 1", false), read("timer 2", false), read("click 1", true), read("click 2", true)]);

    assert.deepEqual(started, ["running", "click 1", "click 2", "timer 1", "timer 2"]);
  });

  it("starts no read that was cancelled while it waited, and gives its turn on; a turn is free again once nothing waits", async () => {
    const turns = new ReadTurns(1);
    const cancelled = new AbortController();
    const started: string[] = [];
    const held = Promise.withResolvers<string>();
    const read = (name: string, answer: Promise<string>, by: AbortSignal = signal): Promise<string> => turns.takeAsync(false, by, () => {
      started.push(name);
      return answer;
    });

    const all = Promise.allSettled([read("held", held.promise), read("cancelled", Promise.resolve("read"), cancelled.signal), read("next", Promise.resolve("read"))]);
    cancelled.abort();
    held.resolve("read");
    const settled = await all;
    await read("last", Promise.resolve("read"));

    assert.deepEqual([started, settled.map(t => t.status)], [["held", "next", "last"], ["fulfilled", "rejected", "fulfilled"]]);
  });
});
