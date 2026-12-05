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
import { MethodFailureException, type WorkItem, WorkTracker } from "@noldova/desktop.runtime";
import { FakeRuntimePartContext } from "@noldova/desktop.runtime/testing";
import { describe, test } from "vitest";

import { FailureCode, GitNames } from "@noldova/git.protocol";

import { GitStoppingException } from "../../src/exceptions/git-stopping.exception.ts";
import { WriteUnnamedException } from "../../src/exceptions/write-unnamed.exception.ts";
import { WriteWork } from "../../src/services/write-work.ts";

class TrackedWork {
  public readonly tracker: WorkTracker = new WorkTracker(() => undefined);
  public readonly work: WriteWork;

  public constructor() {
    const context: FakeRuntimePartContext = new FakeRuntimePartContext();
    context.answer("beginWork", (description: string): WorkItem => this.tracker.begin(description));
    this.work = new WriteWork(context);
  }
}

describe("WriteWork", () => {
  test("reports a running write as work named by its operation and its repository's folder, and ends the report as the write ends, a failed one too, even one that throws before it starts", async () => {
    const { tracker, work }: TrackedWork = new TrackedWork();
    const seen: (readonly string[])[] = [];

    await work.runAsync(GitNames.rebaseMethod, path.join("projects", "site"), undefined, async () => {
      seen.push(tracker.descriptions);
    });
    await assert.rejects(work.runAsync(GitNames.cloneMethod, path.join("projects", "copy"), undefined, async () => {
      seen.push(tracker.descriptions);
      throw new Error("The clone failed.");
    }), /The clone failed\./u);
    await assert.rejects(work.runAsync(GitNames.pushMethod, "site", undefined, () => {
      seen.push(tracker.descriptions);
      throw new Error("The push couldn't start.");
    }), /The push couldn't start\./u);

    assert.deepEqual([seen, tracker.descriptions], [[["Git: Rebasing in site"], ["Git: Cloning copy"], ["Git: Pushing site"]], []]);
  });

  test("refuses a write with no work name before it reports work or runs", async () => {
    const { tracker, work }: TrackedWork = new TrackedWork();
    const ran: string[] = [];

    await assert.rejects(work.runAsync("git.other", "site", undefined, async () => {
      ran.push("git.other");
    }), (error: unknown) => error instanceof WriteUnnamedException && error.method === "git.other"
      && error.message === "git.other has no work name, so it can't be shown while it runs.");
    assert.deepEqual([ran, tracker.descriptions], [[], []]);
  });

  test("aborts a write's signal when the caller cancels it or the work stops, waits for stopped writes to end, and refuses any write after a stop", async () => {
    const { tracker, work }: TrackedWork = new TrackedWork();
    const ended: string[] = [];
    const reasons: unknown[] = [];
    const caller: AbortController = new AbortController();

    const cancelled: Promise<void> = work.runAsync(GitNames.fetchMethod, "site", caller.signal, signal => new Promise<void>(resolve => {
      signal.addEventListener("abort", () => {
        ended.push("fetch");
        resolve();
      });
    }));
    caller.abort();
    await cancelled;
    const running: Promise<void> = work.runAsync(GitNames.cloneMethod, "copy", undefined, signal => new Promise<void>(resolve => {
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
