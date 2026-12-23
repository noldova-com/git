/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { StepQueue } from "../../src/services/step-queue.ts";

describe("StepQueue", () => {
  it("runs one step at a time, an urgent one before those that waited longer, and goes on after one that fails", async () => {
    const queue = new StepQueue();
    const ran: string[] = [];
    const stepAsync = async (name: string): Promise<string> => {
      ran.push(`${name} starts`);
      await Promise.resolve();
      ran.push(`${name} ends`);
      return name;
    };

    const failing = assert.rejects(queue.addAsync(() => false, () => Promise.reject(new Error("failed"))), { message: "failed" });
    const results = Promise.all([queue.addAsync(() => false, () => stepAsync("first")), queue.addAsync(() => true, () => stepAsync("urgent"))]);
    await failing;
    const names = await results;
    const later = await queue.addAsync(() => false, () => stepAsync("later"));

    assert.deepEqual([names, later], [["first", "urgent"], "later"]);
    assert.deepEqual(ran, ["urgent starts", "urgent ends", "first starts", "first ends", "later starts", "later ends"]);
  });
});
