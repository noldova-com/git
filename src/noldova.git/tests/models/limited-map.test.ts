/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { LimitedMap } from "../../src/models/limited-map.ts";
import { LoopTurns } from "../fixtures/loop-turns.fixture.ts";

describe("LimitedMap", () => {
  test("keeps the items' order when later items finish first, never running more than the limit at once", async () => {
    const waiting: (() => void)[] = [];
    const finished: number[] = [];
    let running = 0;
    let most = 0;
    const mapped = LimitedMap.mapAsync([1, 2, 3, 4, 5], 2, async item => {
      most = Math.max(most, ++running);
      await new Promise<void>(resolve => waiting.push(resolve));
      running--;
      finished.push(item);

      return item * 10;
    });
    for (await LoopTurns.nextAsync(); waiting.length > 0; await LoopTurns.nextAsync())
      waiting.pop()?.();

    assert.deepEqual(await mapped, [10, 20, 30, 40, 50]);
    assert.deepEqual(finished, [2, 3, 4, 5, 1]);
    assert.equal(most, 2);
  });

  test("starts no item once one has failed, and fails as the first to fail, though an item before it fails later", async () => {
    const started: number[] = [];
    const failing = new Map<number, (error: Error) => void>();
    const mapped = LimitedMap.mapAsync([1, 2, 3, 4], 2, item => {
      started.push(item);

      return new Promise<number>((_resolve, reject) => failing.set(item, reject));
    });
    const failed = assert.rejects(mapped, { message: "two" });
    await LoopTurns.nextAsync();
    failing.get(2)?.(new Error("two"));
    await LoopTurns.nextAsync();
    failing.get(1)?.(new Error("one"));
    await LoopTurns.nextAsync();

    await failed;
    assert.deepEqual(started, [1, 2]);
  });

  test("maps no items to none", async () => {
    assert.deepEqual(await LimitedMap.mapAsync([], 4, () => Promise.resolve(1)), []);
  });
});
