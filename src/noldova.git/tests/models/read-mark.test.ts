/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ReadMark } from "../../src/models/read-mark.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { WatchedWorktree } from "../../src/models/watched-worktree.ts";

describe("ReadMark", () => {
  test("keeps the watch, or none, its writes and noticed changes by then, and when", () => {
    const watch = new WatchedWorktree("key", "/r", new RepositoryFolders("/r", "/r/.git", "/r/.git"));
    const mark = new ReadMark(watch, 2, 3, 40);

    assert.deepEqual([mark.watch === watch, mark.generation, mark.noticed, mark.startedAt], [true, 2, 3, 40]);
    assert.equal(new ReadMark(null, 0, 0, 0).watch, null);
  });

  test("stays as it was when the watch moves on", () => {
    const watch = new WatchedWorktree("key", "/r", new RepositoryFolders("/r", "/r/.git", "/r/.git"));
    const mark = new ReadMark(watch, watch.generation, watch.noticed, 40);

    watch.generation++;
    watch.noticed++;

    assert.deepEqual([mark.generation, mark.noticed], [0, 0]);
  });
});
