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

  test("puts a chosen line in the place of the chosen one it stands for, beside lines that stay", () => {
    const moved = [" a", "-b", "-c", "+x", "+  c", " d"];

    assert.deepEqual([writtenOf(moved, [1, 3]), writtenOf(moved, [2, 4]), writtenOf(moved, [1, 2, 3, 4]), writtenOf(moved, [])],
      ["a\nx\nc\nd\n", "a\nb\n  c\nd\n", "a\nx\n  c\nd\n", "a\nb\nc\nd\n"]);
    assert.deepEqual([writtenOf(moved, [1, 3], true), writtenOf(moved, [2, 4], true)], ["a\nb\n  c\nd\n", "a\nx\nc\nd\n"]);
  });

  test("puts each of several chosen lines in its own place", () => {
    const rows = ["-a", "-b", "-c", "-d", "+A", "+B", "+C"];

    assert.deepEqual([writtenOf(rows, [0, 2, 4, 6]), writtenOf(rows, [2, 5])], ["A\nb\nC\nd\n", "a\nb\nB\nd\n"]);
  });

  test("takes chosen lines out, or puts them in, where no line stays for them to stand among", () => {
    assert.deepEqual([writtenOf(["-a", "-b", "+x"], [0]), writtenOf(["-a", "+x", "+y"], [0, 2])], ["b\n", "y\n"]);
    assert.deepEqual([writtenOf([" a", "+x", "+y", " b"], [2]), writtenOf(["-a"], [0])], ["a\ny\nb\n", ""]);
  });

  test("puts lines added alone after the ones that stay when they end the run and a line left out stands for each of those", () => {
    assert.equal(writtenOf(["-a", "+A", "+x"], [2]), "a\nx\n");
    assert.deepEqual([writtenOf(["-a", "-b", "+A", "+x"], [3]), writtenOf(["-a", "+x", "+A"], [1]), writtenOf(["-a", "+x"], [1])], [null, null, null]);
    assert.equal(writtenOf(["-a", "+A", "+x", "+B", "+y"], [2, 4]), null);
  });

  test("tells no place when the chosen lines of the two sides don't pair up, or pair across lines left as they are", () => {
    assert.equal(writtenOf(["-a", "-b", "-c", "+x"], [0, 2, 3]), null);
    assert.deepEqual([writtenOf(["-b", "-c", "+B", "+C"], [0, 3]), writtenOf(["-b", "-c", "+B", "+C", " d"], [0, 3])], [null, null]);
  });

  test("keeps a last line without a break last, and tells no place for a line after it", () => {
    assert.deepEqual([writtenOf([" a", "-b", note, "+b", "+c", note], [1, 3, 4]), writtenOf([" a", "-b", note, "+b", "+c", note], [4]),
      writtenOf(["-a", "+x", " b", note], [0, 1])], ["a\nb\nc", null, "x\nb"]);
  });

  test("keeps the byte order mark both sides have once, at the start, whichever line comes first", () => {
    const rows = [`-${mark}a`, `+${mark}new`, "+a", " b"];

    assert.deepEqual([writtenOf(rows, [0, 1]), writtenOf(rows, [0, 2]), writtenOf(rows, [0, 1, 2], true), writtenOf([` ${mark}a`, "+b"], [1])],
      [`${mark}new\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`]);
    assert.equal(writtenOf([`-${mark}a`, `+${mark}b`], [0]), "");
  });

  test("takes a byte order mark only one side has along with its line, and tells no place when another line would come before it", () => {
    assert.deepEqual([writtenOf(["-a", `+${mark}a`], [0, 1]), writtenOf([`-${mark}a`, "+a"], [0, 1]), writtenOf(["-a", "-b", `+${mark}x`, "+y"], [1, 3]),
      writtenOf(["-a", "-b", "-c", `+${mark}x`], [1, 3])], [`${mark}a\n`, "a\n", "a\ny\n", null]);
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
