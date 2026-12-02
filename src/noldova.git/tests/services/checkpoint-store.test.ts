/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";

import {
  CaptureOutcome, CaptureRequest, CaptureResult, PreviewOutcome, PreviewRequest, PreviewResult, RestoreOutcome, RestoreRequest, RestoreResult
} from "@noldova/checkpoints.protocol";
import { FailureCode } from "@noldova/git.protocol";
import { afterEach, describe, test, vi } from "vitest";

import { CapturedChange } from "../../src/enums/captured-change.ts";
import { CheckpointFailedException } from "../../src/exceptions/checkpoint-failed.exception.ts";
import { CheckpointGoneException } from "../../src/exceptions/checkpoint-gone.exception.ts";
import { UndoNotPossibleException } from "../../src/exceptions/undo-not-possible.exception.ts";
import { CheckpointStore } from "../../src/services/checkpoint-store.ts";
import { FakeCheckpoints } from "../fixtures/fake-checkpoints.fixture.ts";

class CaptureFailure {
  public readonly result: CaptureResult;
  public readonly change: CapturedChange;
  public readonly advice: string;

  public constructor(result: CaptureResult, change: CapturedChange, advice: string) {
    this.result = result;
    this.change = change;
    this.advice = advice;
  }
}

describe("CheckpointStore", () => {
  const top = path.resolve("work", "project");
  const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
  const failed = (message: string) => (error: unknown): boolean =>
    error instanceof CheckpointFailedException && error.code === FailureCode.Unavailable && error.message === message;

  test("takes nothing and can't put anything back while the checkpoints module is missing or off", async () => {
    const store = new CheckpointStore(() => null);

    assert.equal(await store.captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard), null);
    await assert.rejects(store.restoreAsync(top, id, ["a.txt"]), UndoNotPossibleException);
  });

  test("takes a checkpoint of only the given paths in the working folder, under an identity of its path, and answers its id", async () => {
    const checkpoints = new FakeCheckpoints();
    const other = new FakeCheckpoints();

    const taken = await new CheckpointStore(() => checkpoints).captureAsync(top, "Before discarding 2 files in Git", ["a.txt", "src/b.ts"], CapturedChange.Discard);
    await new CheckpointStore(() => other).captureAsync(path.resolve("work", "other"), "Before", ["a.txt"], CapturedChange.Discard);

    const [request] = checkpoints.captures;
    assert.equal(taken, FakeCheckpoints.id);
    assert.ok(request instanceof CaptureRequest);
    assert.deepEqual([request.folder.path, request.label, request.paths, request.asOf, request.folder.identity.startsWith("git-"), request.folder.identity.length],
      [top, "Before discarding 2 files in Git", ["a.txt", "src/b.ts"], null, true, 44]);
    assert.notEqual(other.captures[0]?.folder.identity, request.folder.identity);
  });

  test("fails, saying what to do, when the module couldn't take the checkpoint", async () => {
    const lead = "The checkpoint before this change couldn't be taken, so nothing was changed.";
    const cases: readonly CaptureFailure[] = [
      new CaptureFailure(new CaptureResult(CaptureOutcome.TooLarge, null, null, null, 2 * 1024 * 1024 * 1024, 512 * 1024 * 1024), CapturedChange.Discard,
        "The files it changes are over 512 MiB together: choose fewer files, or move the large ones out of the repository's folder first."),
      new CaptureFailure(new CaptureResult(CaptureOutcome.TooLarge, null, null, null, 3 * 1024 * 1024 * 1024, 2 * 1024 * 1024 * 1024), CapturedChange.StashApply,
        "The files the stash changes are over 2 GiB together: move the large ones out of the repository's folder first, then apply the stash again."),
      new CaptureFailure(new CaptureResult(CaptureOutcome.LowDiskSpace, null, 1, 2), CapturedChange.StashApply, "The disk is too full for it: free some space, then try again."),
      new CaptureFailure(new CaptureResult(CaptureOutcome.HeldUp, null, null, null), CapturedChange.Discard, "A restore of this folder is running: try again once it's done."),
      new CaptureFailure(new CaptureResult(CaptureOutcome.FolderMissing, null, null, null), CapturedChange.Discard,
        "The repository's folder is missing or was moved: open it again, then try again.")
    ];

    for (const failure of cases) {
      const checkpoints = new FakeCheckpoints();
      checkpoints.capture = failure.result;
      await assert.rejects(new CheckpointStore(() => checkpoints).captureAsync(top, "Before", ["a.txt"], failure.change), failed(`${lead} ${failure.advice}`));
    }
  });

  test("puts only the given paths back, restoring the plan its preview made for them", async () => {
    const checkpoints = new FakeCheckpoints();

    await new CheckpointStore(() => checkpoints).restoreAsync(top, id, ["a.txt", "src/b.ts"]);

    const [preview] = checkpoints.previews;
    assert.ok(preview instanceof PreviewRequest);
    assert.deepEqual([preview.folder.path, preview.checkpoint, preview.paths], [top, id, ["a.txt", "src/b.ts"]]);
    assert.ok(checkpoints.restores[0] instanceof RestoreRequest);
    assert.equal(checkpoints.restores[0]?.plan, checkpoints.preview.plan);
    assert.equal(checkpoints.restores[0]?.folder.identity, preview.folder.identity);
  });

  test("refuses as gone, naming why, when the module no longer holds the checkpoint at the preview or at the restore", async () => {
    const unplanned = new FakeCheckpoints();
    unplanned.preview = new PreviewResult(PreviewOutcome.CheckpointMissing, null);
    const unrestored = new FakeCheckpoints();
    unrestored.restore = new RestoreResult(RestoreOutcome.CheckpointMissing, null, null);
    const gone = (error: unknown): boolean => error instanceof CheckpointGoneException && error.code === FailureCode.Refused
      && error.message === "The checkpoint this undo needs is gone, so the write can't be undone. Undo no longer offers it.";

    await assert.rejects(new CheckpointStore(() => unplanned).restoreAsync(top, id, ["a.txt"]), gone);
    await assert.rejects(new CheckpointStore(() => unrestored).restoreAsync(top, id, ["a.txt"]), gone);
    assert.deepEqual([unplanned.restores, unrestored.restores.length], [[], 1]);
  });

  test("fails, naming why, when the module can't plan the restore or carry it out", async () => {
    const planless = new FakeCheckpoints();
    planless.preview = new PreviewResult(PreviewOutcome.FolderMissing, null);
    const unrestored = new FakeCheckpoints();
    unrestored.restore = new RestoreResult(RestoreOutcome.MovedOn, null, null);

    await assert.rejects(new CheckpointStore(() => planless).restoreAsync(top, id, ["a.txt"]),
      failed("The discarded files couldn't be put back from their checkpoint (FolderMissing)."));
    await assert.rejects(new CheckpointStore(() => unrestored).restoreAsync(top, id, ["a.txt"]),
      failed("The discarded files couldn't be put back from their checkpoint (MovedOn)."));
    assert.deepEqual([planless.restores, unrestored.restores.length], [[], 1]);
  });

  describe("its limit on a checkpoint before a change", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("fails a capture still running 2 minutes on, and not a millisecond before, saying nothing was changed, and tells the module to stop", async () => {
      vi.useFakeTimers();
      const checkpoints = new FakeCheckpoints();
      checkpoints.onCapture = () => new Promise<void>(() => undefined);
      let settled = false;

      const capture = new CheckpointStore(() => checkpoints).captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard).finally(() => {
        settled = true;
      });
      const rejected = assert.rejects(capture, failed("The checkpoint before this change didn't finish within 2 minutes, so nothing was changed. Try again; if it happens again, restart the app."));
      await vi.advanceTimersByTimeAsync(119_999);
      const before = [settled, checkpoints.captureSignals[0]?.aborted];
      await vi.advanceTimersByTimeAsync(1);
      await rejected;

      assert.deepEqual([before, checkpoints.captureSignals[0]?.aborted], [[false, false], true]);
    });

    test("ends the wait at once with the caller's reason when the caller cancels, before or during the capture, and leaves no timer then or after a capture that finishes or fails", async () => {
      vi.useFakeTimers();
      const checkpoints = new FakeCheckpoints();
      checkpoints.onCapture = () => new Promise<void>(() => undefined);
      const finished = new FakeCheckpoints();
      const failing = new FakeCheckpoints();
      failing.onCapture = () => Promise.reject(new Error("The module failed."));
      const reason = new Error("cancelled by the caller");
      const during = new AbortController();
      const store = new CheckpointStore(() => checkpoints);

      const cancelled = assert.rejects(store.captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard, during.signal), reason);
      during.abort(reason);
      await cancelled;
      await assert.rejects(store.captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard, AbortSignal.abort(reason)), reason);
      await new CheckpointStore(() => finished).captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard);
      await assert.rejects(new CheckpointStore(() => failing).captureAsync(top, "Before", ["a.txt"], CapturedChange.Discard), new Error("The module failed."));

      assert.deepEqual([checkpoints.captureSignals.map(u => u?.aborted), vi.getTimerCount()], [[true, true], 0]);
    });
  });

  describe("its limit on an undo from a checkpoint", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("fails a preview still running 2 minutes on, and not a millisecond before, saying nothing was undone, tells the module to stop, and restores nothing", async () => {
      vi.useFakeTimers();
      const checkpoints = new FakeCheckpoints();
      checkpoints.onPreview = () => new Promise<void>(() => undefined);
      let settled = false;

      const restore = new CheckpointStore(() => checkpoints).restoreAsync(top, FakeCheckpoints.id, ["a.txt"]).finally(() => {
        settled = true;
      });
      const rejected = assert.rejects(restore, failed("The checkpoint to undo from didn't answer within 2 minutes, so nothing was undone. Try again; if it happens again, restart the app."));
      await vi.advanceTimersByTimeAsync(119_999);
      const before = [settled, checkpoints.previewSignals[0]?.aborted];
      await vi.advanceTimersByTimeAsync(1);
      await rejected;

      assert.deepEqual([before, checkpoints.previewSignals[0]?.aborted, checkpoints.restores.length, vi.getTimerCount()], [[false, false], true, 0, 0]);
    });

    test("fails a restore still running 2 minutes after its preview answered, and not a millisecond before, saying it may still be putting files back, tells the module to stop, and holds the repository until the module's restore ends", async () => {
      vi.useFakeTimers();
      const checkpoints = new FakeCheckpoints();
      const { promise: ended, resolve: end } = Promise.withResolvers<void>();
      checkpoints.onPreview = () => new Promise<void>(t => setTimeout(t, 90_000));
      checkpoints.onRestore = () => ended;
      const store = new CheckpointStore(() => checkpoints);
      let settled = false;

      const restore = store.restoreAsync(top, FakeCheckpoints.id, ["a.txt"]).finally(() => {
        settled = true;
      });
      const rejected = assert.rejects(restore, failed("Putting the files back from the checkpoint didn't finish within 2 minutes, and it may still be putting files back. "
        + "Git holds this repository's writes until it ends; check the files then."));
      await vi.advanceTimersByTimeAsync(90_000 + 119_999);
      const before = [settled, checkpoints.restoreSignals[0]?.aborted, store.isRestoring(top)];
      await vi.advanceTimersByTimeAsync(1);
      await rejected;
      const stopped = [checkpoints.restoreSignals[0]?.aborted, store.isRestoring(top), store.isRestoring(path.resolve("work", "other"))];
      end();
      await vi.advanceTimersByTimeAsync(0);

      assert.deepEqual([before, checkpoints.previewSignals[0]?.aborted, stopped, store.isRestoring(top), vi.getTimerCount()],
        [[false, false, false], false, [true, true, false], false, 0]);
    });

    test("holds the repository when the request is cancelled while the module restores, until the module's restore fails", async () => {
      vi.useFakeTimers();
      const checkpoints = new FakeCheckpoints();
      const { promise: ended, reject: fail } = Promise.withResolvers<void>();
      const { promise: restoring, resolve: started } = Promise.withResolvers<void>();
      checkpoints.onRestore = () => {
        started();
        return ended;
      };
      const store = new CheckpointStore(() => checkpoints);
      const cancel = new AbortController();

      const restore = store.restoreAsync(top, FakeCheckpoints.id, ["a.txt"], cancel.signal);
      await restoring;
      cancel.abort(new Error("The window went away."));
      await assert.rejects(restore, /The window went away\./u);
      const held = store.isRestoring(top);
      fail(new Error("The module's restore failed."));
      await vi.advanceTimersByTimeAsync(0);

      assert.deepEqual([held, store.isRestoring(top)], [true, false]);
    });

    test("leaves the repository free when the module's restore answers within the limit", async () => {
      const store = new CheckpointStore(() => new FakeCheckpoints());

      await store.restoreAsync(top, FakeCheckpoints.id, ["a.txt"]);

      assert.equal(store.isRestoring(top), false);
    });
  });

  test("knows the checkpoints module's service by its methods", () => {
    assert.deepEqual([
      CheckpointStore.isCheckpoints(new FakeCheckpoints()),
      CheckpointStore.isCheckpoints({ captureAsync: () => null, previewRestoreAsync: () => null }),
      CheckpointStore.isCheckpoints({ captureAsync: () => null, previewRestoreAsync: () => null, restoreAsync: 1 })
    ], [true, false, false]);
  });
});
