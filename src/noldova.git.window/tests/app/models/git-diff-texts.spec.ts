/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitDiffTexts } from "../../../src/app/models/git-diff-texts.ts";

describe("GitDiffTexts", () => {
  it("are the same for the same two texts, whatever their line endings, and differ for another text on either side or the two the other way round", () => {
    const texts: GitDiffTexts = GitDiffTexts.of("one\ntwo\n", "one\n2\n");
    const others: readonly GitDiffTexts[] = [GitDiffTexts.of("one\ntwo\n", "one\n2\n"), GitDiffTexts.of("one\r\ntwo\r\n", "one\n2\r\n"), GitDiffTexts.of("one\ntwo\n", "one\n3\n"),
      GitDiffTexts.of("one\nowt\n", "one\n2\n"), GitDiffTexts.of("one\n2\n", "one\ntwo\n"), GitDiffTexts.of("one\ntwo\n", "one\n2")];

    expect(others.map(t => texts.equals(t))).toEqual([true, true, false, false, false, false]);
  });
});
