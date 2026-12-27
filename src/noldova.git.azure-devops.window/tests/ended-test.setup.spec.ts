/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { Wait } from "./fixtures/wait.fixture.ts";

describe("ended test setup", () => {
  let polls: number = 0;

  it("fails a wait that runs out before the test does, naming what it waited for", async () => {
    Wait.beginTest(20);

    await expect(Wait.until(() => expect("shown").toBe("asked"))).rejects.toThrow(/^The test's time ran out waiting for \(\) => /u);
  });

  it("leaves a wait going when it ends", async () => {
    void Wait.until(() => expect(++polls).toBeLessThan(0));
    let later: number = 0;
    await Wait.until(() => expect(++later).toBeGreaterThan(5));
    expect(polls).toBeGreaterThan(1);
  });

  it("starts with no wait of the test before it still polling", async () => {
    const before: number = polls;
    let later: number = 0;
    await Wait.until(() => expect(++later).toBeGreaterThan(5));
    expect(polls).toBe(before);
  });
});
