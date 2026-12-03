/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";

import "@noldova/context.core";
import { CaptureRequest, FolderReference, PreviewOutcome, PreviewRequest, RestoreOutcome, RestoreRequest } from "@noldova/checkpoints.protocol";

import type { CapturedChange } from "../enums/captured-change.ts";
import { CheckpointFailedException } from "../exceptions/checkpoint-failed.exception.ts";
import { CheckpointGoneException } from "../exceptions/checkpoint-gone.exception.ts";
import { UndoNotPossibleException } from "../exceptions/undo-not-possible.exception.ts";
import type { ICheckpoints } from "../interfaces/i-checkpoints.ts";
import { Resources } from "../resources.ts";

export class CheckpointStore {
  private readonly find: () => ICheckpoints | null;
  private readonly restoring: Map<string, Promise<void>> = new Map();

  public constructor(find: () => ICheckpoints | null) {
    this.find = find;
  }

  public get isAvailable(): boolean {
    return !Object.isNull(this.find());
  }

  public isRestoring(top: string): boolean {
    return this.restoring.has(top);
  }

  public static isCheckpoints(service: object): service is ICheckpoints {
    return Resources.checkpointsMethods.every(t => Object.isFunction(Reflect.get(service, t)));
  }

  public async captureAsync(top: string, label: string, paths: readonly string[], change: CapturedChange, signal?: AbortSignal): Promise<string | null> {
    const checkpoints = this.find();
    if (Object.isNull(checkpoints))
      return null;
    const result = await CheckpointStore.withinAsync(within => checkpoints.captureAsync(new CaptureRequest(CheckpointStore.folderOf(top), label, null, paths), within),
      Resources.captureTimedOut, signal);
    if (!result.outcome.isCaptured || Object.isNull(result.checkpoint))
      throw new CheckpointFailedException(Resources.formatCaptureFailed(result.outcome.value, result.contentLimit, change));
    return result.checkpoint.id;
  }

  public async restoreAsync(top: string, checkpoint: string, paths: readonly string[], signal?: AbortSignal, beforeRestore?: () => Promise<void>): Promise<void> {
    const checkpoints = this.find();
    if (Object.isNull(checkpoints))
      throw new UndoNotPossibleException(Resources.undoCheckpointsOff);
    const folder = CheckpointStore.folderOf(top);
    const preview = await CheckpointStore.withinAsync(within => checkpoints.previewRestoreAsync(new PreviewRequest(folder, checkpoint, paths), within),
      Resources.previewTimedOut, signal);
    if (preview.outcome.value === PreviewOutcome.CheckpointMissing.value)
      throw new CheckpointGoneException();
    if (!preview.outcome.isPlanned || Object.isNull(preview.plan))
      throw new CheckpointFailedException(Resources.formatRestoreFailed(preview.outcome.value));
    const plan = preview.plan;
    await beforeRestore?.();
    const restore = await CheckpointStore.withinAsync(within => checkpoints.restoreAsync(new RestoreRequest(folder, plan), within), Resources.restoreTimedOut, signal,
      running => this.holdUntilSettled(top, running));
    if (restore.outcome.value === RestoreOutcome.CheckpointMissing.value)
      throw new CheckpointGoneException();
    if (!restore.outcome.isRestored)
      throw new CheckpointFailedException(Resources.formatRestoreFailed(restore.outcome.value));
  }

  private holdUntilSettled(top: string, running: Promise<unknown>): void {
    this.restoring.set(top, running.then(() => undefined, () => undefined).finally(() => this.restoring.delete(top)));
  }

  private static async withinAsync<T>(
    run: (signal: AbortSignal) => Promise<T>, timedOut: string, signal?: AbortSignal, onLeft?: (running: Promise<T>) => void
  ): Promise<T> {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(new CheckpointFailedException(timedOut)), Resources.checkpointDeadline);
    const within = Object.isUndefined(signal) ? deadline.signal : AbortSignal.any([signal, deadline.signal]);
    const { promise: stopped, reject } = Promise.withResolvers<never>();
    const stop = (): void => reject(within.reason);
    if (within.aborted)
      stop();
    else
      within.addEventListener("abort", stop, { once: true });
    const running: Promise<T> = run(within);
    try {
      return await Promise.race([running, stopped]);
    }
    catch (error) {
      if (within.aborted)
        onLeft?.(running);
      throw error;
    }
    finally {
      clearTimeout(timer);
      within.removeEventListener("abort", stop);
    }
  }

  private static folderOf(top: string): FolderReference {
    return new FolderReference(Resources.checkpointIdentityPrefix + createHash(Resources.checkpointIdentityHash).update(top).digest("hex").slice(0, Resources.checkpointIdentityLength), top);
  }
}
