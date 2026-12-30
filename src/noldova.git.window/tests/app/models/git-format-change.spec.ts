/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { LineCounts, LineEndChange } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFormatKind } from "../../../src/app/enums/git-format-kind.ts";
import { GitFormatChange } from "../../../src/app/models/git-format-change.ts";
import { Resources } from "../../../src/resources.ts";

describe("GitFormatChange", () => {
  it.each([
    [LineEndChange.ToCrLf, null, null, "Only the line endings changed, from LF to CRLF.", "The line endings changed, from LF to CRLF."],
    [LineEndChange.ToLf, null, null, "Only the line endings changed, from CRLF to LF.", "The line endings changed, from CRLF to LF."],
    [LineEndChange.Mixed, null, null, "Only the line endings changed, some to CRLF and others to LF.", "The line endings changed, some to CRLF and others to LF."],
    [null, true, null, "Only a byte order mark was added.", "A byte order mark was added."],
    [null, false, null, "Only the byte order mark was removed.", "The byte order mark was removed."],
    [null, null, true, "Only the executable bit was added.", "The executable bit was added."],
    [null, null, false, "Only the executable bit was removed.", "The executable bit was removed."]
  ])("says that %s, %s, %s is all that changed, and says it in its own sentence beside changed lines", (lineEnds, byteOrderMark, executable, only, beside) => {
    const change: GitFormatChange = new GitFormatChange(lineEnds, byteOrderMark, executable);

    expect([change.noteOf(true), change.noteOf(false)]).toEqual([only, beside]);
  });

  it("says each of several changes in a sentence, and nothing without one", () => {
    const every: string = "The line endings changed, from LF to CRLF. A byte order mark was added. The executable bit was removed.";

    expect([true, false].map(t => new GitFormatChange(LineEndChange.ToCrLf, true, false).noteOf(t))).toEqual([every, every]);
    expect([true, false].map(t => new GitFormatChange(null, null, null).noteOf(t))).toEqual([null, null]);
  });

  it("names a row's changes in the place of counts of zero, and leaves a row with counted lines, or with nothing to name, its counts", () => {
    const textOf = (lineEnds: boolean, byteOrderMark: boolean, executable: boolean | null, added: number = 0, removed: number = 0): string =>
      Resources.formatKinds(GitFormatChange.kindsOf(new LineCounts(added, removed, undefined, lineEnds, byteOrderMark), executable));

    expect([textOf(true, false, null), textOf(false, true, null), textOf(false, false, true), textOf(false, false, false), textOf(true, true, true)])
      .toEqual(["line endings", "byte order mark", "executable bit", "executable bit", "line endings, byte order mark, executable bit"]);
    expect([textOf(true, false, true, 1), textOf(true, false, null, 0, 1), textOf(false, false, null), GitFormatChange.kindsOf(null, true).join()]).toEqual(["", "", "", ""]);
  });

  it("names in one sentence, and in the question before putting them back, the kinds that any of the files changed in, and no other", () => {
    const { LineEnds, ByteOrderMark, Executable } = GitFormatKind;
    const kindsOf = (...rows: readonly (readonly GitFormatKind[])[]): readonly GitFormatKind[] => GitFormatChange.allOf(rows);
    const cases: readonly (readonly [number, readonly GitFormatKind[]])[] = [
      [5, kindsOf([LineEnds], [LineEnds])], [5, kindsOf([ByteOrderMark])], [5, kindsOf([Executable])], [6, kindsOf([ByteOrderMark], [LineEnds])],
      [7, kindsOf([Executable], [LineEnds, ByteOrderMark])]
    ];

    expect(cases.map(([files, kinds]) => Resources.formatOnlyKinds(files, kinds))).toEqual([
      "Only the line endings changed in five files.", "Only the byte order mark changed in five files.", "Only the executable bit changed in five files.",
      "Only line endings or byte order marks changed in six files.", "Only line endings, byte order marks or executable bits changed in seven files."
    ]);
    expect([Resources.formatRestoreTitle(5), Resources.formatRestore(5, [LineEnds], false), Resources.formatRestore(6, [LineEnds, ByteOrderMark], false),
      Resources.formatRestoreTitle(1), Resources.formatRestore(1, [LineEnds, ByteOrderMark], false)].map(t => t.replace(" This can't be undone.", ""))).toEqual([
      "Restore five files?", "Five files in the working folder go back to what is staged. Only their line endings changed.",
      "Six files in the working folder go back to what is staged. Only their line endings or byte order marks changed.",
      "Restore one file?", "One file in the working folder goes back to what is staged. Only its line endings and byte order mark changed."
    ]);
  });
});
