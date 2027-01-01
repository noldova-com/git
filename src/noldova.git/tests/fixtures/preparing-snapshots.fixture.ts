/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { RefSnapshot } from "../../src/models/ref-snapshot.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";

// Runs a step once its next snapshot is read, as something that happens while a write is prepared.
export class PreparingSnapshots extends RefSnapshotReader {
  public onPrepared: (() => Promise<unknown>) | null = null;

  public override async readAsync(folders: RepositoryFolders, withIndex: boolean, signal?: AbortSignal): Promise<RefSnapshot> {
    const snapshot = await super.readAsync(folders, withIndex, signal);
    const step = this.onPrepared;
    this.onPrepared = null;
    await step?.();
    return snapshot;
  }
}
