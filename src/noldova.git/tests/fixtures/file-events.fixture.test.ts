/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { Resources } from "../../src/resources.ts";
import { CleanUps } from "./clean-ups.fixture.ts";
import { FileEventsFixture } from "./file-events.fixture.ts";

describe("FileEventsFixture", () => {
  const cleanUps: CleanUps = new CleanUps();
  let folder: string;

  beforeEach(async () => {
    const root = await mkdtemp(path.join(tmpdir(), "noldova-file-events-"));
    cleanUps.add(() => rm(root, { recursive: true, force: true }));
    folder = path.join(root, "file-events");
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("counts no try whose wait the test process held well past its end, and fails naming the stall rather than the machine's file events", async () => {
    const stall = async (): Promise<void> => {
      const until = performance.now() + 50 + FileEventsFixture.stallMilliseconds + 100;
      while (performance.now() < until)
        await Promise.resolve();
    };

    await assert.rejects(FileEventsFixture.requireTimelyAsync(folder, stall, 50, 800),
      (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith("The test process stalled past the 50 ms a watch waits to hear its cookie file in each of ")
        && error.message.endsWith("this is the test process's load, not the machine's file events or the module."));
  });

  test("fails naming the machine's file-event delay when no file's event arrives within the watch's wait", async () => {
    await assert.rejects(FileEventsFixture.requireTimelyAsync(folder, async () => await Promise.resolve(), 50, 200, Number.POSITIVE_INFINITY),
      (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith("This machine's file events, FSEvents on macOS, are too slow for git.watch: no 3 files in a row of ")
        && error.message.includes("within the 50 ms a watch waits to hear its cookie file, and none of their events arrived.")
        && error.message.endsWith("this is the machine's file-event delay, not the module's."));
  });

  test("fails naming the likely file-event delay when the module logged that it didn't hear a watch's cookie, whatever the folder's spelling, and passes any other line", () => {
    const unheard = Resources.formatCookieUnseen(path.join(folder, ".git"));
    const empty = Resources.formatCookieUnseen(String.empty);

    assert.throws(() => FileEventsFixture.requireWatchHeard(["other", unheard]), (error: unknown) => error instanceof assert.AssertionError
      && error.message === `The watch didn't hear its cookie file within the 5000 ms it waits, and counted itself started through its fallback. This machine's file events reached a watch within that wait shortly before, so the likely cause is a delay in them, FSEvents on macOS, that began since; if this machine's events stay on time, look at the watch's cookie files and the folders they go in. It logged: ${unheard}`);
    assert.doesNotThrow(() => FileEventsFixture.requireWatchHeard([]));
    assert.doesNotThrow(() => FileEventsFixture.requireWatchHeard(["other", empty, Resources.formatCookieUnwritten(folder, "Error: denied")]));
  });
});
