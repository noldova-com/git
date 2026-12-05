/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";

import "@noldova/context.core";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException, WorkTracker } from "@noldova/desktop.runtime";
import { describe, test } from "vitest";

import { FailureCode, GitNames } from "@noldova/git.protocol";

import { GitStoppingException } from "../../src/exceptions/git-stopping.exception.ts";
import { WriteWork } from "../../src/services/write-work.ts";

describe("WriteWork", () => {
  test("reports a running write as work named by its operation and its repository's folder, and ends the report as the write ends, a failed one too, even one that throws before it starts", async () => {
    const tracker = new WorkTracker(() => undefined);
    const work = new WriteWork({ beginWork: t => tracker.begin(t) });
    const seen: (readonly string[])[] = [];

    await work.runAsync(GitNames.rebaseMethod, path.join("projects", "site"), undefined, async () => {
      seen.push(tracker.descriptions);
    });
    await assert.rejects(work.runAsync(GitNames.cloneMethod, path.join("projects", "copy"), undefined, async () => {
      seen.push(tracker.descriptions);
      throw new Error("The clone failed.");
    }), /The clone failed\./u);
    await work.runAsync("git.other", "site", undefined, async () => {
      seen.push(tracker.descriptions);
    });
    await assert.rejects(work.runAsync(GitNames.pushMethod, "site", undefined, () => {
      seen.push(tracker.descriptions);
      throw new Error("The push couldn't start.");
    }), /The push couldn't start\./u);

    assert.deepEqual([seen, tracker.descriptions], [[["Git: Rebasing in site"], ["Git: Cloning copy"], ["Git: Changing site"], ["Git: Pushing site"]], []]);
  });

  test("aborts a write's signal when the caller cancels it or the work stops, waits for stopped writes to end, and refuses any write after a stop", async () => {
    const tracker = new WorkTracker(() => undefined);
    const work = new WriteWork({ beginWork: t => tracker.begin(t) });
    const ended: string[] = [];
    const reasons: unknown[] = [];
    const caller = new AbortController();

    const cancelled = work.runAsync(GitNames.fetchMethod, "site", caller.signal, signal => new Promise<void>(resolve => {
      signal.addEventListener("abort", () => {
        ended.push("fetch");
        resolve();
      });
    }));
    caller.abort();
    await cancelled;
    const running = work.runAsync(GitNames.cloneMethod, "copy", undefined, signal => new Promise<void>(resolve => {
      signal.addEventListener("abort", () => void Promise.resolve().then(() => {
        reasons.push(signal.reason);
        ended.push("clone removed");
        resolve();
      }));
    }));
    const listed: readonly string[] = tracker.descriptions;
    await work.stopAsync();
    ended.push("stopped");
    await running;

    await assert.rejects(work.runAsync(GitNames.pushMethod, "site", undefined, async () => {
      ended.push("push");
    }), (error: unknown) => error instanceof GitStoppingException && error.code === FailureCode.Unavailable && error.message === "Git is stopping, so nothing was changed.");
    assert.deepEqual([listed, ended, tracker.descriptions], [["Git: Cloning copy"], ["fetch", "clone removed", "stopped"], []]);
    assert.deepEqual(reasons.map(t => t instanceof MethodFailureException ? [t.failure.code, t.failure.message] : t),
      [[DesktopCode.Cancelled, "The change was stopped before it finished."]]);
  });
});
