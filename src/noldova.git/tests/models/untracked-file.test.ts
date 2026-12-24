/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FileState, LineCounts } from "@noldova/git.protocol";

import { UntrackedFile } from "../../src/models/untracked-file.ts";
import { StatusEntries } from "../fixtures/status-entries.fixture.ts";

describe("UntrackedFile", () => {
  const entry = StatusEntries.of("a.txt", FileState.Untracked, FileState.Untracked);
  const counts = new LineCounts(3, 0);

  test("keeps the entry, its file and its size, with no line counts at first", () => {
    const file = new UntrackedFile(entry, "/r/a.txt", 12);

    assert.deepEqual([file.entry === entry, file.file, file.size, file.counts], [true, "/r/a.txt", 12, null]);
  });

  test("answers a copy with another size or other counts, itself unchanged and the rest kept", () => {
    const file = new UntrackedFile(entry, "/r/a.txt", 12, counts);

    assert.deepEqual([file.withSize(null), file.withCounts(null)],
      [new UntrackedFile(entry, "/r/a.txt", null, counts), new UntrackedFile(entry, "/r/a.txt", 12, null)]);
    assert.deepEqual([file.size, file.counts], [12, counts]);
  });
});
