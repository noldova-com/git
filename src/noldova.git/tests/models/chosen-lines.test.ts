/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ChosenLines } from "../../src/models/chosen-lines.ts";

describe("ChosenLines", () => {
  const mark: string = Buffer.from("﻿").toString("latin1");
  const note: string = "\\ No newline at end of file";
  const writtenOf = (rows: readonly string[], chosen: readonly number[], staged: boolean = false): string | null =>
    new ChosenLines(rows.map(t => `${t}\n`), new Set(chosen), staged).written;

  test("puts the chosen lines in the place of a block whose every line of the index is chosen, in both directions", () => {
    const moved = [" a", "-b", "-c", "+x", "+  c", " d"];

    assert.deepEqual([writtenOf(moved, [1, 2, 3]), writtenOf(moved, [1, 2, 4]), writtenOf(moved, [1, 2, 3, 4]), writtenOf(moved, [])],
      ["a\nx\nd\n", "a\n  c\nd\n", "a\nx\n  c\nd\n", "a\nb\nc\nd\n"]);
    assert.deepEqual([writtenOf(moved, [1, 3, 4], true), writtenOf(moved, [2, 3, 4], true)], ["a\nb\nd\n", "a\nc\nd\n"]);
  });

  test("takes chosen lines out, or puts them in, where no line stays for them to stand among", () => {
    assert.deepEqual([writtenOf(["-a", "-b", "+x"], [0]), writtenOf(["-a", "+x", "+y"], [0, 2])], ["b\n", "y\n"]);
    assert.deepEqual([writtenOf([" a", "+x", "+y", " b"], [2]), writtenOf(["-a"], [0])], ["a\ny\nb\n", ""]);
    assert.deepEqual([writtenOf(["-a", "+x", "+y"], [1], true), writtenOf([" a", "-x", "-y", " b"], [2], true)], ["y\n", "a\ny\nb\n"]);
  });

  test("tells no place, in both directions, when a chosen line would join lines of its block that stay", () => {
    const example = ["-old", "-a", "-b", "+  a", "+new", "+  b"];
    const wrapped = ["-a", "-b", "+try {", "+  a", "+  b", "+}"];

    assert.deepEqual([writtenOf(example, [0, 4]), writtenOf(example, [0, 4], true)], [null, null]);
    assert.deepEqual([writtenOf(wrapped, [2]), writtenOf(wrapped, [5]), writtenOf(wrapped, [0], true)], [null, null, null]);
    assert.deepEqual([writtenOf(["-a", "+A", "+x"], [2]), writtenOf(["-b", "-c", "+B", "+C"], [0, 2])], [null, null]);
  });

  test("weighs each block on its own, and tells no place when one of them has none", () => {
    const rows = ["-a", "-b", "+A", " c", "-d", "+D", " e", "-f", "+F"];

    assert.deepEqual([writtenOf(rows, [0, 4, 5]), writtenOf(rows, [0, 2, 4, 5]), writtenOf(rows, [4, 5, 8])], ["b\nc\nD\ne\nf\n", null, null]);
  });

  test("keeps a last line without a break as it is", () => {
    const rows = [" a", "-b", note, "+b", "+c", note];

    assert.deepEqual([writtenOf(rows, [1, 3, 4]), writtenOf(rows, [4]), writtenOf(["-a", "+x", " b", note], [0, 1])], ["a\nb\nc", null, "x\nb"]);
  });

  test("keeps the byte order mark both sides have once, at the start, whichever line comes first", () => {
    const rows = [`-${mark}a`, `+${mark}new`, "+a", " b"];

    assert.deepEqual([writtenOf(rows, [0, 1]), writtenOf(rows, [0, 2]), writtenOf(rows, [0, 1, 2], true), writtenOf([` ${mark}a`, "+b"], [1])],
      [`${mark}new\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`]);
    assert.equal(writtenOf([`-${mark}a`, `+${mark}b`], [0]), "");
  });

  test("takes a byte order mark only one side has along with its line", () => {
    assert.deepEqual([writtenOf(["-a", `+${mark}a`], [0, 1]), writtenOf([`-${mark}a`, "+a"], [0, 1]), writtenOf(["-a", "-b", `+${mark}x`, "+y"], [0, 1, 3])],
      [`${mark}a\n`, "a\n", "y\n"]);
  });

  test("gives the index's own text as it is", () => {
    assert.equal(new ChosenLines([" a\n", "-b\n", "+c\n"], new Set([1]), false).index, "a\nb\n");
    assert.equal(new ChosenLines([" a\n", "-b\n", "+c\n"], new Set([1]), true).index, "a\nc\n");
  });

  test("places the lines of a file of 200,000 changed lines", () => {
    const rows = [...Array.from({ length: 200_000 }, (_, index) => `+${index}`), " end"];

    assert.equal(writtenOf(rows, rows.map((_, index) => index))?.length, 1_288_894);
  });
});
