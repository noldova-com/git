/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { describe, test } from "vitest";

import { ConflictMarkers } from "../../src/models/conflict-markers.ts";

describe("ConflictMarkers", () => {
  test("finds each of git's marker lines, with or without a label, at any line's start", () => {
    for (const text of ["<<<<<<< ours\n", "a\n<<<<<<<\n", "a\n||||||| base\n", "a\n=======\nb", "b\n>>>>>>> theirs", "b\r\n>>>>>>>\r\n"])
      assert.equal(ConflictMarkers.has(text), true, text);
  });

  test("ignores marker-like text that isn't a whole marker at a line's start", () => {
    for (const text of ["", "plain\n", " <<<<<<< ours\n", "<<<<<<<< eight\n", "<<<<<<<x\n", "========\n", "======= not alone\n", "a <<<<<<< b\n", "<<<<<<"])
      assert.equal(ConflictMarkers.has(text), false, text);
  });

  const merged = "a\n<<<<<<< main\nours\nsame\n||||||| base\nold\nsame\n=======\ntheirs\nsame\n>>>>>>> side\nz\n";

  const isSame = (text: string, other: string): boolean => {
    const [sides, others] = [ConflictMarkers.sidesOf(text), ConflictMarkers.sidesOf(other)];
    return !Object.isNull(sides) && !Object.isNull(others) && sides.isSameAs(others);
  };

  test.each([
    ["other labels", merged.replaceAll("main", "HEAD").replaceAll(" base", "")],
    ["no base", "a\n<<<<<<< main\nours\nsame\n=======\ntheirs\nsame\n>>>>>>> side\nz\n"],
    ["the lines both sides share outside the conflict", "a\n<<<<<<< main\nours\n=======\ntheirs\n>>>>>>> side\nsame\nz\n"],
    ["CRLF line ends", merged.replaceAll("\n", "\r\n")]
  ])("takes a text with %s as the same merge", (_case, text) => {
    assert.equal(isSame(text, merged), true);
  });

  test.each([
    ["a line changed outside the conflict", merged.replace("a\n", "b\n")],
    ["only the base changed", merged.replace("old", "old, edited")],
    ["one of two bases taken out", `${merged}${merged}`.replace("||||||| base\nold\nsame\n", "")],
    ["our side changed", merged.replace("ours", "ours, edited")],
    ["their side changed", merged.replace("theirs", "theirs, edited")],
    ["the conflict solved with our side", "a\nours\nsame\nz\n"],
    ["a conflict that never ends", "a\n<<<<<<< main\nours\n"],
    ["a marker out of order", "a\n<<<<<<< main\nours\n>>>>>>> side\nz\n"],
    ["a line of a side that only begins like a marker", merged.replace("ours", "=======ours")]
  ])("takes a text with %s as another one", (_case, text) => {
    assert.equal(isSame(text, merged), false);
  });

  test("gives the whole text as each side has it, with its line ends, and the base of each conflict that shows one", () => {
    assert.deepEqual({ ...ConflictMarkers.sidesOf(`${merged.replaceAll("\n", "\r\n")}<<<<<<< a\n1\n=======\n2\n>>>>>>> b\nend`) },
      { ours: "a\r\nours\r\nsame\r\nz\r\n1\nend", theirs: "a\r\ntheirs\r\nsame\r\nz\r\n2\nend", bases: ["old\r\nsame\r\n"] });
  });

  test("reads a line of equals signs outside a conflict, such as a heading's, as text", () => {
    assert.equal(isSame(`Title\n=======\n${merged}`, `Title\n=======\n${merged}`), true);
  });

  test("never takes two texts whose markers don't pair up as the same merge", () => {
    assert.equal(isSame("<<<<<<< a\n", "<<<<<<< a\n"), false);
  });
});
