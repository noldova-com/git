/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { describe, test } from "vitest";

import { UndoCancel, UndoCancels } from "../../src/services/undo-cancels.ts";

describe("UndoCancels", () => {
  const cancelled = (error: unknown): boolean => error instanceof MethodFailureException && error.failure.code === DesktopCode.Cancelled
    && error.failure.message === "The undo was cancelled before it changed anything.";

  test("cancels a running undo by its key until it begins writing, refusing to begin once cancelled, and gives the cancel rather than the undo's own error", async () => {
    const cancels = new UndoCancels();
    const writings: string[] = [];
    const first = new UndoCancel("a", () => writings.push("a"));
    const held = Promise.withResolvers<void>();

    const running = cancels.runAsync(first, async () => {
      await held.promise;
      first.beginWriting();
    });
    cancels.cancel("b");
    const beforeCancel = first.isCancelled;
    cancels.cancel("a");
    held.resolve();

    await assert.rejects(running, cancelled);
    assert.deepEqual([beforeCancel, first.isCancelled, writings], [false, true, []]);
    await assert.rejects(cancels.runAsync(new UndoCancel("a", () => undefined), async () => { throw new RangeError("Broken."); }), RangeError);
  });

  test("ignores a cancel once the undo begins writing, so it runs to its end, and forgets an undo once it ends", async () => {
    const cancels = new UndoCancels();
    const writings: string[] = [];
    const undo = new UndoCancel("a", () => writings.push("a"));
    const held = Promise.withResolvers<void>();

    const running = cancels.runAsync(undo, async () => {
      undo.beginWriting();
      await held.promise;
      return "done";
    });
    cancels.cancel("a");
    held.resolve();
    const done = await running;
    const ended = new UndoCancel("b", () => undefined);
    await cancels.runAsync(ended, async () => await Promise.resolve());
    cancels.cancel("b");

    assert.deepEqual([done, undo.isCancelled, writings, ended.isCancelled], ["done", false, ["a"], false]);
  });
});
