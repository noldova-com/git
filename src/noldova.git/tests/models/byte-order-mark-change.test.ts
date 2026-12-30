/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { DiffFile, DiffHunk, DiffLine, FileChange, LineKind } from "@noldova/git.protocol";
import { describe, test } from "vitest";

import { ByteOrderMarkChange } from "../../src/models/byte-order-mark-change.ts";

describe("ByteOrderMarkChange", () => {
  const mark = "\ufeff";
  const removed = (text: string): DiffLine => new DiffLine(LineKind.Removed, 1, null, text);
  const added = (text: string): DiffLine => new DiffLine(LineKind.Added, null, 1, text);
  const unended: DiffLine = new DiffLine(LineKind.NoNewlineAtEnd, null, null, "");
  const hunk = (lines: readonly DiffLine[], oldStart: number = 1, newStart: number = 1): DiffHunk => new DiffHunk(oldStart, 1, newStart, 1, "", lines);
  const isAllOf = (hunks: readonly DiffHunk[], isTruncated: boolean = false): boolean =>
    ByteOrderMarkChange.isAllOf(new DiffFile("a.txt", undefined, "a.txt", undefined, FileChange.Modified, "100644", "100644", false, null, hunks, isTruncated));

  test("finds a mark added or removed before the same first line, also where that line's end changed too or neither side has one", () => {
    for (const lines of [[removed("a"), added(`${mark}a`)], [removed(`${mark}a`), added("a")], [removed("a"), added(`${mark}a\r`)], [removed("a"), unended, added(`${mark}a`), unended]])
      assert.equal(isAllOf([hunk(lines)]), true, JSON.stringify(lines.map(t => t.text)));
  });

  test("finds none beside any other change: the line's text, its missing end, more lines, more hunks, a later line, or a diff that was cut", () => {
    const marked = [removed("a"), added(`${mark}a`)];
    for (const [hunks, name] of [[[hunk([removed("a"), added(`${mark}b`)])], "text"], [[hunk([removed("a"), added("b")])], "no mark"], [[hunk([removed("a"), unended, added(`${mark}a`)])], "end"],
      [[hunk([...marked, added("b")])], "more lines"], [[hunk([added(`${mark}a`)])], "one side"], [[hunk([])], "no line"], [[], "no hunk"], [[hunk(marked), hunk(marked, 9, 9)], "more hunks"],
      [[hunk(marked, 2)], "later before"], [[hunk(marked, 1, 2)], "later after"]] as const)
      assert.equal(isAllOf(hunks), false, name);
    assert.equal(isAllOf([hunk(marked)], true), false);
  });
});
