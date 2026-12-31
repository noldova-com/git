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
  // The mark as a diff parsed as Latin-1 has it.
  const mark = "\u00ef\u00bb\u00bf";
  const removed = (text: string): DiffLine => new DiffLine(LineKind.Removed, 1, null, text);
  const added = (text: string): DiffLine => new DiffLine(LineKind.Added, null, 1, text);
  const unended: DiffLine = new DiffLine(LineKind.NoNewlineAtEnd, null, null, "");
  const hunk = (lines: readonly DiffLine[], oldStart: number = 1, newStart: number = 1): DiffHunk => new DiffHunk(oldStart, 1, newStart, 1, "", lines);
  const lineEndsOf = (hunks: readonly DiffHunk[], isTruncated: boolean = false, change: FileChange = FileChange.Modified): boolean | null =>
    ByteOrderMarkChange.of(new DiffFile("a.txt", undefined, "a.txt", undefined, change, change === FileChange.Added ? null : "100644", change === FileChange.Deleted ? null : "100644", false, null, hunks, isTruncated))?.lineEnds ?? null;

  test("finds a mark added or removed before the same first line, and tells whether that line's end changed too", () => {
    for (const [lines, lineEnds] of [[[removed("a"), added(`${mark}a`)], false], [[removed(`${mark}a`), added("a")], false], [[removed("a\r"), added(`${mark}a\r`)], false],
      [[removed("a"), added(`${mark}a\r`)], true], [[removed("a\r"), added(`${mark}a`)], true], [[removed(`${mark}a`), added("a\r")], true], [[removed(`${mark}a\r`), added("a")], true],
      [[removed("a"), unended, added(`${mark}a`), unended], false]] as const)
      assert.equal(lineEndsOf([hunk(lines)]), lineEnds, JSON.stringify(lines.map(t => t.text)));
  });

  test("finds a mark that is all an empty file got or a file lost, but none in a new or a deleted file, in a line with an end or in a later line", () => {
    const got = [added(mark), unended];
    const lost = [removed(mark), unended];
    assert.deepEqual([lineEndsOf([hunk(got, 0, 1)]), lineEndsOf([hunk(lost, 1, 0)])], [false, false]);
    assert.deepEqual([lineEndsOf([hunk(got, 0, 1)], false, FileChange.Added), lineEndsOf([hunk(lost, 1, 0)], false, FileChange.Deleted), lineEndsOf([hunk([added(mark)], 0, 1)]),
      lineEndsOf([hunk([removed(mark)], 1, 0)]), lineEndsOf([hunk(got, 1, 2)]), lineEndsOf([hunk(lost, 2, 1)]), lineEndsOf([hunk([added("a"), unended], 0, 1)])], Array.from({ length: 7 }, () => null));
  });

  test("finds none where a line without an end gained or lost a carriage return, which is its own text there", () => {
    for (const [before, after] of [["a", `${mark}a\r`], ["a\r", `${mark}a`], [`${mark}a`, "a\r"], [`${mark}a\r`, "a"]] as const)
      assert.equal(lineEndsOf([hunk([removed(before), unended, added(after), unended])]), null, JSON.stringify([before, after]));
  });

  test("takes one carriage return at most for a line's ending, on each side by itself, so any other is text", () => {
    const rows = ["a", "a\r", "a\r\r", "a\r\r\r"].map(before => ["a", "a\r", "a\r\r", "a\r\r\r"].map(after =>
      [[before, `${mark}${after}`], [`${mark}${before}`, after]].map(([old, now]) => lineEndsOf([hunk([removed(old ?? ""), added(now ?? "")])]))));
    const same = [false, false];
    const ended = [true, true];
    const none = [null, null];

    assert.deepEqual(rows, [[same, ended, none, none], [ended, same, none, none], [none, none, same, none], [none, none, none, same]]);
  });

  test("finds none beside any other change: the line's text, its missing end, more lines, more hunks, a later line, or a diff that was cut", () => {
    const marked = [removed("a"), added(`${mark}a`)];
    for (const [hunks, name] of [[[hunk([removed("a"), added(`${mark}b`)])], "text"], [[hunk([removed("a"), added("b")])], "no mark"], [[hunk([removed("a"), unended, added(`${mark}a`)])], "end"],
      [[hunk([...marked, added("b")])], "more lines"], [[hunk([added(`${mark}a`)])], "one side"], [[hunk([])], "no line"], [[], "no hunk"], [[hunk(marked), hunk(marked, 9, 9)], "more hunks"],
      [[hunk(marked, 2)], "later before"], [[hunk(marked, 1, 2)], "later after"]] as const)
      assert.equal(lineEndsOf(hunks), null, name);
    assert.equal(lineEndsOf([hunk(marked)], true), null);
  });
});
