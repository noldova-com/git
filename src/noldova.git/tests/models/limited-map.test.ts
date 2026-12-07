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
    const settled = (): Promise<void> => new Promise(resolve => setImmediate(resolve));
    for (await settled(); waiting.length > 0; await settled())
      waiting.pop()?.();

    assert.deepEqual(await mapped, [10, 20, 30, 40, 50]);
    assert.deepEqual(finished, [2, 3, 4, 5, 1]);
    assert.equal(most, 2);
  });

  test("maps no items to none and fails as the first failing item does", async () => {
    assert.deepEqual(await LimitedMap.mapAsync([], 4, () => Promise.resolve(1)), []);
    await assert.rejects(LimitedMap.mapAsync([1, 2], 4, item => item === 2 ? Promise.reject(new Error("two")) : Promise.resolve(item)), { message: "two" });
  });
});
