/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

import {
  CaptureMode, CaptureOutcome, type CaptureRequest, CaptureResult, Checkpoint, CheckpointsNames, PreviewOutcome, type PreviewRequest, PreviewResult, RestoreOutcome,
  RestorePlan, type RestoreRequest, RestoreResult
} from "@noldova/checkpoints.protocol";

import type { ICheckpoints } from "../../src/interfaces/i-checkpoints.ts";

export class FakeCheckpoints implements ICheckpoints {
  public static readonly id: string = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
  private static readonly STATE: string = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

  public readonly [CheckpointsNames.serviceBrand]: true = true;
  public readonly captures: CaptureRequest[] = [];
  public readonly captureSignals: (AbortSignal | undefined)[] = [];
  public readonly previews: PreviewRequest[] = [];
  public readonly previewSignals: (AbortSignal | undefined)[] = [];
  public readonly restores: RestoreRequest[] = [];
  public readonly restoreSignals: (AbortSignal | undefined)[] = [];
  private static readonly TOO_LARGE: CaptureResult = new CaptureResult(CaptureOutcome.TooLarge, null, null, null, 2 * 1024 * 1024 * 1024, 1024 * 1024 * 1024);
  private static readonly CHECKPOINT: Checkpoint = new Checkpoint(FakeCheckpoints.id, new Date("2026-11-22T12:00:00.000Z"), CaptureMode.EveryFile, null, []);

  public capture: CaptureResult = new CaptureResult(CaptureOutcome.Captured, FakeCheckpoints.CHECKPOINT, null, null);
  public preview: PreviewResult = new PreviewResult(PreviewOutcome.Planned, new RestorePlan(FakeCheckpoints.id, [], [], 0, 0, FakeCheckpoints.STATE, null));
  public restore: RestoreResult = new RestoreResult(RestoreOutcome.Restored, FakeCheckpoints.CHECKPOINT, null);
  public refusesWholeFolder: boolean = false;
  public readonly held: string[] = [];
  public onCapture: () => Promise<void> = () => Promise.resolve();
  public onPreview: () => Promise<void> = () => Promise.resolve();
  public onRestore: (request: RestoreRequest) => Promise<void> = () => Promise.resolve();

  public async captureAsync(request: CaptureRequest, signal?: AbortSignal): Promise<CaptureResult> {
    this.captures.push(request);
    this.captureSignals.push(signal);
    this.held.push(...(request.paths ?? []).filter(t => FakeCheckpoints.isStored(request.folder.path, t)));
    await this.onCapture();
    return this.refusesWholeFolder && Object.isNull(request.paths) ? FakeCheckpoints.TOO_LARGE : this.capture;
  }

  public async previewRestoreAsync(request: PreviewRequest, signal?: AbortSignal): Promise<PreviewResult> {
    this.previews.push(request);
    this.previewSignals.push(signal);
    await this.onPreview();
    return this.preview;
  }

  public async restoreAsync(request: RestoreRequest, signal?: AbortSignal): Promise<RestoreResult> {
    this.restores.push(request);
    this.restoreSignals.push(signal);
    await this.onRestore(request);
    return this.restore;
  }

  private static isStored(top: string, file: string): boolean {
    let folder = top;
    for (const part of file.split("/")) {
      let names: readonly string[] = [];
      try {
        names = readdirSync(folder);
      } catch {
        return false;
      }
      if (!names.includes(part))
        return false;
      folder = path.join(folder, part);
    }
    return true;
  }
}
