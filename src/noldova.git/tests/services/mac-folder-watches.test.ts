/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { beforeEach, describe, test } from "vitest";

import type { IMacFolderWatchListener } from "@noldova/desktop.runtime";

import { MacFolderWatches } from "../../src/services/mac-folder-watches.ts";

describe("MacFolderWatches", () => {
  let told: (string | null)[];
  let watch: Disposable;
  let system: IMacFolderWatchListener;

  beforeEach(() => {
    told = [];
    const watches = new MacFolderWatches((folder, isRecursive, listener) => {
      told.push(`opened ${folder} ${isRecursive ? "with" : "without"} its subfolders`);
      system = listener;
      return { [Symbol.dispose]: () => void told.push("closed") };
    });
    watch = watches.open("/work", false, {
      onStarted: () => void told.push("started"),
      onChanged: name => void told.push(name),
      onFailed: failure => void told.push(failure)
    });
  });

  test("opens the folder's watch as asked, says it started only when the system does, and closes it once", () => {
    assert.deepEqual(told, ["opened /work without its subfolders"]);
    system.onStarted();
    watch[Symbol.dispose]();

    assert.deepEqual(told.slice(1), ["started", "closed"]);
  });

  test("tells each changed name by itself, null for events the system lost, and nothing for none", () => {
    system.onChanged(["a.txt", null, "b.txt"]);
    system.onChanged([]);

    assert.deepEqual(told.slice(1), ["a.txt", null, "b.txt"]);
  });

  test("says that macOS refused the watch", () => {
    system.onFailed();

    assert.deepEqual(told.slice(1), ["macOS refused to start the watch."]);
  });
});
