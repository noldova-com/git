/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, onTestFinished, test, vi } from "vitest";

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

  test("puts a chosen line among the lines that stay by the lines of the block that say the same, in both directions", () => {
    const example = ["-old", "-a", "-b", "+  a", "+new", "+  b"];
    const moved = [" a", "-b", "-c", "+x", "+  c", " d"];

    assert.deepEqual([writtenOf(example, [0, 4]), writtenOf(example, [0, 4], true)], ["a\nnew\nb\n", "old\n  a\n  b\n"]);
    assert.deepEqual([writtenOf(moved, [1, 3]), writtenOf(moved, [2, 4]), writtenOf(moved, [1, 3], true)],
      ["a\nx\nc\nd\n", "a\nb\n  c\nd\n", "a\nb\n  c\nd\n"]);
  });

  test("puts a new line chosen alone right after the old ones it stands for, and an old one put back right before the new ones", () => {
    const moved = [" a", "-b", "-c", "+x", "+  c", " d"];

    assert.deepEqual([writtenOf([" a", "-b", "+x", " c"], [2]), writtenOf(moved, [3]), writtenOf(["-a", "-b", "+x", "+y"], [3])],
      ["a\nb\nx\nc\n", "a\nb\nx\nc\nd\n", "a\nb\ny\n"]);
    assert.deepEqual([writtenOf([" a", "-b", "+x", " c"], [1], true), writtenOf(moved, [1], true)], ["a\nb\nx\nc\n", "a\nb\nx\n  c\nd\n"]);
  });

  test("replaces a line with the chosen one that says the same, in both directions, so it never stands twice", () => {
    const [longer, shorter] = [["-a", "-b", "+x\r", "+a\r", "+b\r"], ["-x\r", "-a\r", "-b\r", "+a", "+b"]];

    assert.deepEqual([writtenOf(longer, [4]), writtenOf(longer, [2]), writtenOf(shorter, [2], true)], ["a\nb\r\n", "x\r\na\nb\n", "a\nb\r\n"]);
  });

  test("puts the first and the last line of a wrapper around the lines it moved a level deeper, when it comes and when it goes", () => {
    const wrap = ["-a", "-b", "-c", "+try {", "+  a", "+  b", "+  c", "+}"];
    const unwrap = ["-try {", "-  a", "-  b", "-  c", "-}", "+a", "+b", "+c"];

    assert.deepEqual([writtenOf(wrap, [3]), writtenOf(wrap, [7]), writtenOf(wrap, [3], true), writtenOf(wrap, [7], true)],
      ["try {\na\nb\nc\n", "a\nb\nc\n}\n", "  a\n  b\n  c\n}\n", "try {\n  a\n  b\n  c\n"]);
    assert.deepEqual([writtenOf(unwrap, [0]), writtenOf(unwrap, [4]), writtenOf(unwrap, [0], true), writtenOf(unwrap, [4], true)],
      ["  a\n  b\n  c\n}\n", "try {\n  a\n  b\n  c\n", "try {\na\nb\nc\n", "a\nb\nc\n}\n"]);
  });

  test("tells no place for a line that could stand for more than one that stays, or beside lines chosen only in part", () => {
    assert.deepEqual([writtenOf(["-}", "+  }", "+\t}"], [2]), writtenOf(["-a", "-b", "+  b", "+  a"], [2]),
      writtenOf(["-}", "-  }", "+\t}"], [0], true)], [null, null, null]);
    assert.deepEqual([writtenOf(["-b", "-c", "+B", "+C"], [0, 2]), writtenOf(["-b", "-c", "+B", "+C"], [0, 2], true)], [null, null]);
    assert.equal(writtenOf(["-}", "+  }", "+\t}"], [0, 2]), "\t}\n");
  });

  test("takes only the space around a line as space, not a byte of a letter or a byte order mark inside it", () => {
    const [letter, marked] = [Buffer.from("\u00E0").toString("latin1"), `x${mark}y`];

    assert.deepEqual([writtenOf([`-${letter}`, `+${letter.slice(0, 1)}`], [1]), writtenOf([`-${marked}`, "+xy"], [1])],
      [`${letter}\n${letter.slice(0, 1)}\n`, `${marked}\nxy\n`]);
  });

  test("weighs each block on its own, and tells no place when one of them has none", () => {
    const rows = ["-a", "-b", "+A", " c", "-d", "+D", " e", "-f", "+F"];

    assert.deepEqual([writtenOf(rows, [0, 4, 5]), writtenOf(rows, [0, 2, 4, 5]), writtenOf(rows, [4, 5, 8])],
      ["b\nc\nD\ne\nf\n", null, "a\nb\nc\nD\ne\nf\nF\n"]);
  });

  test("keeps a last line without a break as it is, and tells no place for a line after it", () => {
    const rows = [" a", "-b", note, "+b", "+c", note];

    assert.deepEqual([writtenOf(rows, [1, 3, 4]), writtenOf(rows, [4]), writtenOf(["-a", "+x", " b", note], [0, 1])], ["a\nb\nc", null, "x\nb"]);
  });

  test("keeps the byte order mark both sides have once, at the start, whichever line comes first", () => {
    const rows = [`-${mark}a`, `+${mark}new`, "+a", " b"];

    assert.deepEqual([writtenOf(rows, [0, 1]), writtenOf(rows, [0, 2]), writtenOf(rows, [0, 1, 2], true), writtenOf([` ${mark}a`, "+b"], [1])],
      [`${mark}new\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`, `${mark}a\nb\n`]);
    assert.deepEqual([writtenOf(rows, [1]), writtenOf([`-${mark}a`, `+${mark}b`], [0])], [`${mark}new\na\nb\n`, ""]);
  });

  test("takes a byte order mark only one side has along with its line, and tells no place when another line would come before it", () => {
    assert.deepEqual([writtenOf(["-a", `+${mark}a`], [0, 1]), writtenOf([`-${mark}a`, "+a"], [0, 1]), writtenOf(["-a", "-b", `+${mark}x`, "+y"], [0, 1, 3]),
      writtenOf(["-a", "-b", `+${mark}x`], [2])], [`${mark}a\n`, "a\n", "y\n", null]);
  });

  test("takes a byte order mark at the start of any line but a side's first as part of what the line says, in both directions", () => {
    const rows = [" head", "-alpha", `+${mark}alpha`];

    assert.deepEqual([writtenOf(rows, [2]), writtenOf(rows, [1], true), writtenOf(rows, [1, 2])],
      [`head\nalpha\n${mark}alpha\n`, `head\nalpha\n${mark}alpha\n`, `head\n${mark}alpha\n`]);
    assert.deepEqual([writtenOf(["-alpha", `+${mark}alpha`], [1]), writtenOf([`-${mark}alpha`, "+alpha"], [1])], [`${mark}alpha\n`, "alpha\n"]);
  });

  test("reads only the ends of the lines it matches, not a long run of spaces inside one, nor a line that stays the same", () => {
    const padded = `a${" ".repeat(200_000)}b`;
    const rows = [...Array.from({ length: 100 }, () => ` ${padded}`), `-${padded}`, `+\t${padded}\t `, "+c"];
    const read = vi.spyOn(String.prototype, "charAt");
    onTestFinished(() => read.mockRestore());

    const written = writtenOf(rows, [101, 102]);
    const reads = read.mock.calls.length;

    assert.ok(reads > 0 && reads < 20, `${reads} characters read`);
    assert.equal(written, `${`${padded}\n`.repeat(100)}\t${padded}\t \nc\n`);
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
