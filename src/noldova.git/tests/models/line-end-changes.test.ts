/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { DiffHunk, DiffLine, LineEndChange, LineKind } from "@noldova/git.protocol";
import { describe, test } from "vitest";

import { LineEndChanges } from "../../src/models/line-end-changes.ts";

describe("LineEndChanges", () => {
  // A hunk of lines as git prints them, such as "-a" and "+a\r", with "\\" for the note that the line before has no line ending.
  const hunk = (...lines: readonly string[]): DiffHunk => new DiffHunk(1, 1, 1, 1, "", lines.map(t => t.startsWith("-") ? new DiffLine(LineKind.Removed, 1, null, t.slice(1))
    : t.startsWith("+") ? new DiffLine(LineKind.Added, null, 1, t.slice(1)) : t === "\\" ? new DiffLine(LineKind.NoNewlineAtEnd, null, null, "")
      : new DiffLine(LineKind.Context, 1, 1, t.slice(1))));

  test("tells the way each line's end went by the lines whose text stayed, also beside changed lines, and both ways as mixed", () => {
    const cases: readonly (readonly [readonly DiffHunk[], LineEndChange | null])[] = [
      [[hunk("-a", "-b", "+a\r", "+b\r")], LineEndChange.ToCrLf],
      [[hunk("-a\r", "-b\r", "+a", "+b")], LineEndChange.ToLf],
      [[hunk("-a", "-b\r", "+a\r", "+b")], LineEndChange.Mixed],
      [[hunk("-a", "+a\r"), hunk("-b\r", "+b")], LineEndChange.Mixed],
      [[hunk("-a", "-b", "+a\r", "+new\r")], LineEndChange.ToCrLf],
      [[hunk("-a", "-a", "+a", "+a\r")], LineEndChange.ToCrLf],
      [[hunk(" same", "-a", "+a\r")], LineEndChange.ToCrLf]
    ];
    for (const [hunks, change] of cases)
      assert.equal(LineEndChanges.of(hunks), change, JSON.stringify(hunks.map(t => t.lines.map(u => u.text))));
  });

  test("tells it for lines that were all edited when every one before ended one way and every one after the other", () => {
    assert.equal(LineEndChanges.of([hunk("-a", "-b", "+x\r", "+y\r")]), LineEndChange.ToCrLf);
    assert.equal(LineEndChanges.of([hunk("-a\r", "+x")]), LineEndChange.ToLf);
  });

  test("tells none for edited lines that kept or mixed their line endings, for added or removed lines alone, a last line without an end, and no change", () => {
    for (const lines of [["-a", "+b"], ["-a\r", "+b\r"], ["-a", "-b\r", "+x\r"], ["-a", "+x\r", "+y"], ["+x\r"], ["-x\r"], ["-a", "\\", "+a\r"], []])
      assert.equal(LineEndChanges.of([hunk(...lines)]), null, JSON.stringify(lines));
    assert.equal(LineEndChanges.of([]), null);
  });

  test("tells none for a line removed in one place and an unrelated one added in another, whose endings differ, but still tells a replaced line's beside them", () => {
    assert.equal(LineEndChanges.of([hunk("-a"), hunk("+x\r")]), null);
    assert.equal(LineEndChanges.of([hunk("-a\r"), hunk("+x")]), null);
    assert.equal(LineEndChanges.of([hunk("-a\r"), hunk("-b", "+y\r"), hunk("+x")]), LineEndChange.ToCrLf);
  });

  test("tells the first line's change beside a byte order mark added to it or removed from it, so another line's change the other way makes it mixed", () => {
    assert.equal(LineEndChanges.of([hunk("-a", "+\ufeffa\r"), hunk("-b\r", "+b")]), LineEndChange.Mixed);
    assert.equal(LineEndChanges.of([hunk("-\ufeffa\r", "+a"), hunk("-b", "+b\r")]), LineEndChange.Mixed);
  });
});
