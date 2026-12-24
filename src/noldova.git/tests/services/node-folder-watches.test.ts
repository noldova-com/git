/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { watch } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { NodeFolderWatches } from "../../src/services/node-folder-watches.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

vi.mock(import("node:fs"), { spy: true });

describe("NodeFolderWatches", () => {
  const cleanUps: CleanUps = new CleanUps();
  let folder: string;
  let told: (string | null)[];

  const open = (isRecursive: boolean): Disposable => {
    const opened = new NodeFolderWatches().open(folder, isRecursive, {
      onStarted: () => void told.push("started"),
      onChanged: name => void told.push(name),
      onFailed: failure => void told.push(failure)
    });
    cleanUps.add(() => opened[Symbol.dispose]());
    return opened;
  };
  const watcherOf = (): ReturnType<typeof watch> => {
    const [opened] = vi.mocked(watch).mock.results;
    assert.ok(opened?.type === "return");
    return opened.value;
  };

  beforeEach(async () => {
    vi.mocked(watch).mockClear();
    told = [];
    folder = await realpath(await mkdtemp(path.join(tmpdir(), "git-folder-watches-")));
    cleanUps.add(() => rm(folder, { recursive: true, force: true }));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("watches the folder, with its subfolders only when asked, never keeping the process alive, and says at once that it started", () => {
    const asked = [false, true].map(t => {
      vi.mocked(watch).mockClear();
      open(t);
      return vi.mocked(watch).mock.calls[0]?.slice(0, 2);
    });

    assert.deepEqual(asked, [[folder, { persistent: false }], [folder, { persistent: false, recursive: true }]]);
    assert.deepEqual(told, ["started", "started"]);
  });

  test("tells each change by its name, null where the system gives none, and a failure in its words", () => {
    open(false);
    const watcher = watcherOf();

    watcher.emit("change", "rename", "a.txt");
    watcher.emit("change", "change", null);
    watcher.emit("error", new Error("The folder is gone."));

    assert.deepEqual(told, ["started", "a.txt", null, "Error: The folder is gone."]);
  });

  test("closes the system's watch with its own", () => {
    const opened = open(false);
    const close = vi.spyOn(watcherOf(), "close");

    opened[Symbol.dispose]();

    assert.equal(close.mock.calls.length, 1);
  });
});
