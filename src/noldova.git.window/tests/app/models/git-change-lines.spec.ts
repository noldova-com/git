/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TextDocument } from "@noldova/code.editor";
import { DocumentDiff, LineChange } from "@noldova/code.editor.diff";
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

  it("names both sides of a last line whose line break only one side has, as git pairs them, when a change adds or removes the final line break or appends a line, with line feeds or with carriage returns git keeps on the lines", async () => {
    const ending = (lines: readonly DiffLine[]): DiffFile => new DiffFile("src/a.ts", undefined, "src/a.ts", undefined, FileChange.Modified, null, null, false, null,
      [new DiffHunk(1, 2, 1, lines.filter(t => t.kind !== LineKind.Removed && t.kind !== LineKind.NoNewlineAtEnd).length, "", lines)], false);
    const marker: DiffLine = new DiffLine(LineKind.NoNewlineAtEnd, null, null, "");
    const [context, removed, added] = [new DiffLine(LineKind.Context, 1, 1, "a"), new DiffLine(LineKind.Removed, 2, null, "b"), new DiffLine(LineKind.Added, null, 2, "b")];
    const cases: readonly (readonly [string, string, DiffFile])[] = [
      ["a\nb", "a\nb\n", ending([context, removed, marker, added])],
      ["a\nb\n", "a\nb", ending([context, removed, added, marker])],
      ["a\nb", "a\nb\nc", ending([context, removed, marker, added, new DiffLine(LineKind.Added, null, 3, "c"), marker])],
      ["a\r\nb", "a\r\nb\r\n", ending([context, removed, marker, new DiffLine(LineKind.Added, null, 2, "b\r")])],
      ["a\r\nb\r\n", "a\r\nb", ending([context, new DiffLine(LineKind.Removed, 2, null, "b\r"), added, marker])],
      ["a\r\nb", "a\r\nb\r\nc", ending([context, removed, marker, new DiffLine(LineKind.Added, null, 2, "b\r"), new DiffLine(LineKind.Added, null, 3, "c"), marker])]
    ];

    const named: readonly (readonly number[])[] = await Promise.all(cases.map(async ([original, modified, diffFile]) => {
      using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText(original), TextDocument.fromText(modified));
      await diff.settledAsync();

      return GitChangeLines.of(diffFile, diff.changes.get(0));
    }));

    expect(named).toEqual([[1, 3], [1, 2], [1, 3, 4], [1, 3], [1, 2], [1, 3, 4]]);
  });
});
