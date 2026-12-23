/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { IMacFolderWatchListener } from "@noldova/desktop.runtime";

import { FolderWatches } from "../../src/services/folder-watches.ts";
import { MacFolderWatches } from "../../src/services/mac-folder-watches.ts";
import { NodeFolderWatches } from "../../src/services/node-folder-watches.ts";

describe("FolderWatches", () => {
  it("takes Noldova Desktop's watches on macOS and Node's elsewhere", () => {
    assert.deepEqual(["darwin", "win32", "linux"].map(t => FolderWatches.of(t).constructor), [MacFolderWatches, NodeFolderWatches, NodeFolderWatches]);
  });

  it("passes on what a macOS watch tells, one call for each name and null for lost events, and that it was refused", () => {
    const told: (string | boolean | null)[] = [];
    const listeners: IMacFolderWatchListener[] = [];
    const watches = new MacFolderWatches((folder, isRecursive, listener) => {
      told.push(folder, isRecursive);
      listeners.push(listener);
      return { [Symbol.dispose]: () => void told.push("closed") };
    });

    const watch = watches.open("/work", true, {
      onStarted: () => void told.push("started"),
      onChanged: name => void told.push(name),
      onFailed: failure => void told.push(failure)
    });
    for (const listener of listeners) {
      listener.onStarted();
      listener.onChanged(["a.txt", null]);
      listener.onFailed();
    }
    watch[Symbol.dispose]();

    assert.deepEqual(told, ["/work", true, "started", "a.txt", null, "macOS refused to start the watch.", "closed"]);
  });
});
