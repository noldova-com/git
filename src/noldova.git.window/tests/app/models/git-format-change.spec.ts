/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { LineCounts, LineEndChange } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFormatChange } from "../../../src/app/models/git-format-change.ts";

describe("GitFormatChange", () => {
  it.each([
    [LineEndChange.ToCrLf, null, null, "Only the line ends changed, from LF to CRLF.", "The line ends changed, from LF to CRLF."],
    [LineEndChange.ToLf, null, null, "Only the line ends changed, from CRLF to LF.", "The line ends changed, from CRLF to LF."],
    [LineEndChange.Mixed, null, null, "Only the line ends changed, some to CRLF and others to LF.", "The line ends changed, some to CRLF and others to LF."],
    [null, true, null, "Only a byte order mark was added.", "A byte order mark was added."],
    [null, false, null, "Only the byte order mark was removed.", "The byte order mark was removed."],
    [null, null, true, "Only the executable bit was added.", "The executable bit was added."],
    [null, null, false, "Only the executable bit was removed.", "The executable bit was removed."]
  ])("says that %s, %s, %s is all that changed, and says it in its own sentence beside changed lines", (lineEnds, byteOrderMark, executable, only, beside) => {
    const change: GitFormatChange = new GitFormatChange(lineEnds, byteOrderMark, executable);

    expect([change.noteOf(true), change.noteOf(false)]).toEqual([only, beside]);
  });

  it("says each of several changes in a sentence, and nothing without one", () => {
    const every: string = "The line ends changed, from LF to CRLF. A byte order mark was added. The executable bit was removed.";

    expect([true, false].map(t => new GitFormatChange(LineEndChange.ToCrLf, true, false).noteOf(t))).toEqual([every, every]);
    expect([true, false].map(t => new GitFormatChange(null, null, null).noteOf(t))).toEqual([null, null]);
  });

  it("names a row's changes in the place of counts of zero, and leaves a row with counted lines, or with nothing to name, its counts", () => {
    const textOf = (lineEnds: boolean, byteOrderMark: boolean, executable: boolean | null, added: number = 0, removed: number = 0): string | null =>
      GitFormatChange.rowTextOf(new LineCounts(added, removed, undefined, lineEnds, byteOrderMark), executable);

    expect([textOf(true, false, null), textOf(false, true, null), textOf(false, false, true), textOf(false, false, false), textOf(true, true, true)])
      .toEqual(["line ends", "byte order mark", "executable bit", "executable bit", "line ends, byte order mark, executable bit"]);
    expect([textOf(true, false, true, 1), textOf(true, false, null, 0, 1), textOf(false, false, null), GitFormatChange.rowTextOf(null, true)]).toEqual([null, null, null, null]);
  });
});
