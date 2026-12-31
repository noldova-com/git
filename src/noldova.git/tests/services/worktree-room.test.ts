/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, lstat, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { GitPath } from "../../src/models/git-path.ts";
import { WorktreeRoom } from "../../src/services/worktree-room.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("WorktreeRoom", () => {
  let top: string;
  const notes: GitPath = new GitPath("notes", undefined);

  beforeEach(async () => {
    top = await mkdtemp(path.join(tmpdir(), "worktree-room-"));
  });

  afterEach(async () => {
    vi.mocked(readdir).mockReset();
    await rm(top, { recursive: true, force: true });
  });

  test("takes a folder that can't be listed for one that holds something", async () => {
    await mkdir(path.join(top, "notes"));
    vi.mocked(readdir).mockRejectedValueOnce(Object.assign(new Error("The folder can't be read."), { code: "EACCES" }));

    assert.deepEqual([...await new WorktreeRoom(top, []).blockedAsync([notes])], [[notes, "notes"]]);
    assert.deepEqual([...await new WorktreeRoom(top, []).blockedAsync([notes])], []);
  });

  test("takes a file at the path of one the index lost for one in its way, unless it leaves under that name, and names the one it is under another spelling", async () => {
    const other = new GitPath("Notes", undefined);
    await writeFile(path.join(top, "Notes"), "work\n");
    if (!await lstat(path.join(top, "notes")).then(() => true, () => false))
      await link(path.join(top, "Notes"), path.join(top, "notes"));
    const blockedAsync = async (leaving: readonly GitPath[], absent: readonly GitPath[]): Promise<readonly string[]> =>
      [...(await new WorktreeRoom(top, leaving).blockedAsync([notes], new Set(absent))).values()];

    assert.deepEqual([await blockedAsync([], [notes]), await blockedAsync([], []), await blockedAsync([notes], [notes]), await blockedAsync([other], [notes])],
      [["notes"], [], [], ["Notes"]]);
  });
});
