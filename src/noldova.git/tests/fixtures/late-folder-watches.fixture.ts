/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";

import type { IFolderWatches } from "../../src/interfaces/i-folder-watches.ts";
import type { IFolderWatchListener } from "../../src/interfaces/i-folder-watch-listener.ts";

// Folder watches that start, report and fail only when a test says so.
export class LateFolderWatches implements IFolderWatches {
  private readonly byFolder: Map<string, IFolderWatchListener> = new Map();
  public readonly listeners: IFolderWatchListener[] = [];
  public readonly closed: string[] = [];

  public open(folder: string, _isRecursive: boolean, listener: IFolderWatchListener): Disposable {
    this.listeners.push(listener);
    this.byFolder.set(folder, listener);
    return { [Symbol.dispose]: () => void this.closed.push(folder) };
  }

  public last(folder: string): IFolderWatchListener {
    const listener = this.byFolder.get(folder);
    assert.ok(!Object.isUndefined(listener), `No watch was opened for ${folder}.`);
    return listener;
  }
}
