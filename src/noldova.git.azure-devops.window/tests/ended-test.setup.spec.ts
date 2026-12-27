/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it, onTestFinished } from "vitest";

import { Wait } from "./fixtures/wait.fixture.ts";

describe("ended test setup", () => {
  it("fails a wait that runs out before the test does, naming what it waited for", async () => {
    Wait.beginTest(20);

    await expect(Wait.until(() => expect("shown").toBe("asked"))).rejects.toThrow(/^The test's time ran out waiting for \(\) => /u);
  });

  it("ends a wait the test leaves going, before the next test begins", async () => {
    let polls: number = 0;
    let later: number = 0;
    onTestFinished(async () => {
      const before: number = polls;
      await Wait.until(() => expect(++later).toBeGreaterThan(11));
      expect(polls).toBe(before);
    });
    void Wait.until(() => expect(++polls).toBeLessThan(0));
    await Wait.until(() => expect(++later).toBeGreaterThan(5));
    expect(polls).toBeGreaterThan(1);
  });

  it("refuses a check that gives a promise, which nothing could end", async () => {
    await expect(Wait.until(() => Promise.resolve(true))).rejects.toThrow(/^A wait's check must answer at once, but this one gave a promise: \(\) => /u);
  });

  it("leaves nothing unhandled when a check it refused fails later", async () => {
    const unhandled: unknown[] = [];
    const listening: AbortController = new AbortController();
    onTestFinished(() => listening.abort());
    window.addEventListener("unhandledrejection", event => unhandled.push(event.reason), { signal: listening.signal });
    let fail: (error: Error) => void = () => undefined;
    const late: Promise<void> = new Promise<void>((_, reject) => {
      fail = reject;
    });
    let later: number = 0;

    await expect(Wait.until(() => late)).rejects.toThrow(/^A wait's check must answer at once/u);
    fail(new Error("too late"));
    await Wait.until(() => expect(++later).toBeGreaterThan(5));

    expect(unhandled).toEqual([]);
  });
});
