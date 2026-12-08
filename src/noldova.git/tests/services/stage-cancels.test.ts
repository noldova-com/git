/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { StageCancel, StageCancels } from "../../src/services/stage-cancels.ts";

describe("StageCancels", () => {
  test("cancels only the running stage with the same key, and none once it has ended", async () => {
    const cancels = new StageCancels();
    const running = new StageCancel("[1,\"s1\"]");
    const other = new StageCancel("[2,\"s1\"]");
    const ended = new StageCancel("[1,\"s2\"]");
    await cancels.runAsync(ended, () => Promise.resolve(null));
    const seen: boolean[] = [];

    await cancels.runAsync(running, () => cancels.runAsync(other, async () => {
      cancels.cancel("[1,\"s1\"]");
      cancels.cancel("[1,\"s2\"]");
      seen.push(running.isCancelled, other.isCancelled, ended.isCancelled);
    }));

    assert.deepEqual(seen, [true, false, false]);
  });

  test("forgets a stage whose run fails, passing the failure on", async () => {
    const cancels = new StageCancels();
    const failing = new StageCancel("k");

    await assert.rejects(cancels.runAsync(failing, () => Promise.reject(new Error("failed"))), { message: "failed" });
    cancels.cancel("k");

    assert.equal(failing.isCancelled, false);
  });
});
