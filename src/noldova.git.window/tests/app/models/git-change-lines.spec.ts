/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { LineChange } from "@noldova/code.editor.diff";
import "@noldova/context.core";
import { DiffFile, DiffHunk, DiffLine, FileChange, LineKind } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitChangeLines } from "../../../src/app/models/git-change-lines.ts";

describe("GitChangeLines", () => {
  const file: DiffFile = new DiffFile("src/a.ts", undefined, "src/a.ts", undefined, FileChange.Modified, null, null, false, null, [
    new DiffHunk(1, 3, 1, 3, "", [new DiffLine(LineKind.Context, 1, 1, "a"), new DiffLine(LineKind.Removed, 2, null, "b"), new DiffLine(LineKind.Added, null, 2, "B"),
      new DiffLine(LineKind.Context, 3, 3, "c")]),
    new DiffHunk(9, 2, 9, 3, "", [new DiffLine(LineKind.Context, 9, 9, "h"), new DiffLine(LineKind.Removed, 10, null, "i"), new DiffLine(LineKind.Added, null, 10, "I"),
      new DiffLine(LineKind.Added, null, 11, "J"), new DiffLine(LineKind.NoNewlineAtEnd, null, null, "")])
  ], false);

  it("names a change's removed and added lines by their place among every line of the file's hunks, as the pane's hunk staging counts them", () => {
    expect([
      GitChangeLines.of(file, new LineChange(0, 1, 2, 1, 2)),
      GitChangeLines.of(file, new LineChange(1, 9, 10, 9, 11)),
      GitChangeLines.of(file, new LineChange(0, 9, 10, 9, 9)),
      GitChangeLines.of(file, new LineChange(0, 9, 9, 10, 11))
    ]).toEqual([[1, 2], [5, 6, 7], [5], [7]]);
  });

  it("names no line for a change git's diff doesn't hold", () => {
    expect(GitChangeLines.of(file, new LineChange(0, 4, 6, 4, 5))).toEqual([]);
  });
});
