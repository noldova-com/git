/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { TextDocument } from "@noldova/code.editor";
import { DocumentDiff } from "@noldova/code.editor.diff";
import "@noldova/context.core";
import { LineMatcher } from "@noldova/diff";
import { describe, test } from "vitest";

import { AlikeLines } from "../../src/models/alike-lines.ts";
import { ChosenLines } from "../../src/models/chosen-lines.ts";
import { LineGroup } from "../../src/models/line-group.ts";
import { LineGroupKind } from "../../src/enums/line-group-kind.ts";

describe("AlikeLines", () => {
  const groupsOf = (removed: readonly string[], added: readonly string[]): readonly string[] =>
    new AlikeLines(removed, added, new LineGroup(LineGroupKind.Change, 0, removed.length, 0, added.length)).matches
      .map(match => match.map(t => `${t.kind} ${t.removedStart}-${t.removedEnd} ${t.addedStart}-${t.addedEnd}`).join(", "));
  const writtenOf = (removed: readonly string[], added: readonly string[], chosen: readonly number[], staged: boolean = false): string | null =>
    new ChosenLines([...removed.map(t => `-${t}\n`), ...added.map(t => `+${t}\n`)], new Set(chosen), staged).written;
  // A line of words given by their letter and how often each comes, such as "a3".
  const lineOf = (...counts: readonly string[]): string => counts.flatMap(t => Array.from({ length: Number(t.slice(1)) }, () => t.charAt(0))).join(" ");

  test("gives the lines that stand for each other and the lines between them, in the two outermost of the matches as good", () => {
    const only = "Change 0-0 0-1, Alike 0-1 1-2, Change 1-1 2-2";

    assert.deepEqual(groupsOf(["return read(x);"], ["log(x);", "return read(y);"]), [only, only]);
    assert.deepEqual(groupsOf(["use(a, b);", "end();"], ["use(a, c);", "use(a, d);"]),
      ["Change 0-0 0-1, Alike 0-1 1-2, Change 1-2 2-2", "Change 0-0 0-0, Alike 0-1 0-1, Change 1-2 1-2"]);
    assert.deepEqual(groupsOf(["a();"], ["b();"]), ["Change 0-1 0-1", "Change 0-1 0-1"]);
  });

  test("matches the lines of its change only, counted from the block's start", () => {
    const { matches } = new AlikeLines(["read(a, b);", "read(a, b);"], ["x", "read(a, c);"], new LineGroup(LineGroupKind.Change, 1, 2, 1, 2));
    const expected = [[LineGroupKind.Change, 1, 1, 1, 1], [LineGroupKind.Alike, 1, 2, 1, 2], [LineGroupKind.Change, 2, 2, 2, 2]];

    assert.deepEqual(matches.map(match => match.map(t => [t.kind, t.removedStart, t.removedEnd, t.addedStart, t.addedEnd])), [expected, expected]);
  });

  test("reads a letter of more than one byte as one, as the diff view does", () => {
    const bytesOf = (text: string): string => Buffer.from(text).toString("latin1");

    assert.equal(groupsOf([bytesOf("\u00E9t\u00E9 un")], ["x", bytesOf("\u00E9t\u00EA un")])[0], "Change 0-1 0-2");
    assert.equal(groupsOf([bytesOf("\u00E9t\u00E9 un a")], ["x", bytesOf("\u00E9t\u00E9 un b")])[0], "Change 0-0 0-1, Alike 0-1 1-2, Change 1-1 2-2");
  });

  test("tells nothing in a change too large to compare, so a line chosen alone there has no sure place", () => {
    const [removed, added] = [Array.from({ length: 200 }, (_, i) => `old${i}`), Array.from({ length: 201 }, (_, i) => `new${i}`)];

    assert.deepEqual(groupsOf(removed, added), ["Unclear 0-200 0-201"]);
    assert.equal(writtenOf(removed, added, [200]), null);
    assert.equal(writtenOf(removed, added.slice(1), [200]), [...removed, "new1", ""].join("\n"));
    assert.equal(writtenOf(removed, added, [...removed.keys(), 200]), "new0\n");
  });

  test("puts a new line chosen alone before or after the old one that stays, as the file has it, and an old one put back the same way", () => {
    const [removed, added] = [["return read(x);"], ["log(x);", "return read(y);"]];

    assert.deepEqual([writtenOf(removed, added, [1]), writtenOf(removed, added, [2])], ["log(x);\nreturn read(x);\n", "return read(x);\nreturn read(y);\n"]);
    assert.equal(writtenOf(removed, added, [0], true), "log(x);\nreturn read(x);\nreturn read(y);\n");
    assert.deepEqual([writtenOf(added, removed, [0], true), writtenOf(added, removed, [2])],
      ["log(x);\nreturn read(x);\n", "log(x);\nreturn read(y);\nreturn read(x);\n"]);
  });

  test("replaces a reworked line in its place when both its lines are chosen and others of the block stay", () => {
    const [removed, added] = [["open(file);", "read(file, a);", "stop();"], ["start();", "read(file, b);"]];

    assert.equal(writtenOf(removed, added, [1, 4]), "open(file);\nread(file, b);\nstop();\n");
    assert.equal(writtenOf(removed, added, [1, 3]), "open(file);\nstart();\nstop();\n");
  });

  test("writes a line whose place is the same whichever of the lines as alike the old one became, and nothing where the place depends on it", () => {
    const [removed, added] = [["return read(x);"], ["log(x);", "return read(y);", "return read(z);"]];

    assert.deepEqual([1, 2, 3].map(t => writtenOf(removed, added, [t])),
      ["log(x);\nreturn read(x);\n", null, "return read(x);\nreturn read(z);\n"]);
    assert.deepEqual([0, 1, 2].map(t => writtenOf(added, removed, [t], true)),
      ["log(x);\nreturn read(x);\n", "return read(y);\nreturn read(x);\n", null]);
    assert.equal(writtenOf(removed, added, [0], true), null);
    assert.equal(writtenOf(removed, added, [0, 2]), "return read(y);\n");
  });

  test("writes a line above or below an old one that two new ones are as alike to", () => {
    const [removed, added] = [["use(a, b);"], ["log(start);", "use(a, c);", "use(a, d);", "done();"]];

    assert.deepEqual([writtenOf(removed, added, [1]), writtenOf(removed, added, [4])], ["log(start);\nuse(a, b);\n", "use(a, b);\ndone();\n"]);
  });

  test("writes the one order the matches give where a match between the two outermost has no sure place for the line", () => {
    const [removed, added] = [["c b b", "e e", "b c", "a b"], ["a b d d", "e e b c", "d c a"]];

    assert.equal(writtenOf(removed, added, [1, 2, 3, 4]), "c b b\na b d d\n");
  });

  test("places a line by the better of two matches whose totals differ by less than a billionth", () => {
    const four = [lineOf("a91"), lineOf("b67"), lineOf("c91"), lineOf("d67")];
    const six = [lineOf("a59", "x79"), lineOf("a63", "b58", "x9"), lineOf("b55", "x84"),
      lineOf("c59", "y79"), lineOf("c63", "d58", "y9"), lineOf("d55", "y84")];

    assert.equal(writtenOf(four, six, [7]), [...four.slice(0, 3), six[3], four[3], ""].join("\n"));
    assert.equal(writtenOf(six, four, [3], true), [...four.slice(0, 2), six[3], ...four.slice(2), ""].join("\n"));
  });

  test("refuses a line between two long lines that share the same part of their words with the old one", () => {
    // Both share 20 parts of 37 with it, in 74 words and in 37.
    const [old, long, short] = [lineOf("a20"), lineOf("a20", "x34"), lineOf("a10", "y7")];

    for (const [first = "", second = ""] of [[long, short], [short, long]]) {
      assert.deepEqual([1, 2].map(t => writtenOf([old], [first, second], [t])), [null, `${old}\n${second}\n`]);
      assert.deepEqual([0, 1].map(t => writtenOf([first, second], [old], [t], true)), [`${first}\n${old}\n`, null]);
    }
  });

  test("writes a line above or below several old ones that each could have become more than one new one", () => {
    const [removed, added] = [["use(a, b);", "use(a, c);"], ["start();", "use(a, d);", "use(a, e);", "use(a, f);", "stop();"]];

    assert.deepEqual([writtenOf(removed, added, [2]), writtenOf(removed, added, [6])],
      ["start();\nuse(a, b);\nuse(a, c);\n", "use(a, b);\nuse(a, c);\nstop();\n"]);
    assert.deepEqual([3, 4, 5].map(t => writtenOf(removed, added, [t])), [null, null, "use(a, b);\nuse(a, c);\nuse(a, f);\n"]);
  });

  test("puts a line after the first old one it's alike to, also when an unlike old line follows", () => {
    assert.equal(writtenOf(["return read(x);", "stop();"], ["return read(y);"], [2]), "return read(x);\nreturn read(y);\nstop();\n");
  });

  test("puts old lines before new ones where no two are alike, as the diff shows them", () => {
    assert.equal(writtenOf(["return x;"], ["log(x);", "return y;"], [1]), "return x;\nlog(x);\n");
    assert.equal(writtenOf(["one();", "two();"], ["three();", "four();"], [3]), "one();\ntwo();\nfour();\n");
  });

  test.each([
    { before: ["function a(items) {", "  const total = 0;", "  for (const item of items) {", "    total += item.size;", "  }", "  return total;", "}"],
      after: ["async function b(source) {", "  const items = await source.read();", "  if (items.length === 0) {", "    return 0;", "  }",
        "  for (const item of items) {", "    total += item.size;", "  }", "  log(total);", "  return total / count;", "}"] },
    { before: ["const name = read(a);", "const size = measure(name);", "use(name, size);"],
      after: ["log(\"start\");", "flush();", "const name = await read(a);", "const size = measure(name, 1);", "use(name, size, 2);"] },
    { before: ["one(a, b);", "two(c, d);", "gone();"], after: ["one(a, x);", "two(c, d, e);"] },
    { before: ["if (a) {"], after: ["while (b) {", "if (c) {"] },
    { before: ["return read(x);"], after: ["log(x);", "return read(y);"] },
    { before: ["return read(x);", "stop();"], after: ["return read(y);"] },
    { before: ["return x;"], after: ["log(x);", "return y;"] }
  ])("puts each new line chosen alone where the diff view lines it up, %j", async ({ before, after }) => {
    using diff = new DocumentDiff(TextDocument.fromText(before.join("\n")), TextDocument.fromText(after.join("\n")));
    await diff.settledAsync();
    // The old lines that come before each new line in the view: up to its own one, or all of its section.
    // The view keeps no anchor for a pair at a change's start, since its two lines share the change's first row anyway.
    const expected = diff.changes.toArray().flatMap(change => change.sections.toArray().flatMap(section =>
      Array.from({ length: section.modifiedEnd - section.modifiedStart }, (_, index) => {
        const line = section.modifiedStart + index;
        const anchor = change.anchors.toArray().find(t => t.modified === line);
        const isFirstPair = line === change.modifiedStart && LineMatcher.match(before.slice(change.originalStart, change.originalEnd),
          after.slice(change.modifiedStart, change.modifiedEnd))?.some(t => t.original === 0 && t.modified === 0) === true;
        const place = isFirstPair ? change.originalStart + 1 : Object.isUndefined(anchor) ? section.originalEnd : anchor.original + 1;
        return [...before.slice(0, place), after[line], ...before.slice(place), ""].join("\n");
      })));
    const changed = diff.changes.toArray().flatMap(t => Array.from({ length: t.modifiedEnd - t.modifiedStart }, (_, index) => t.modifiedStart + index));

    assert.deepEqual(changed.map(t => writtenOf(before, after, [before.length + t])), expected);
    assert.ok(expected.length > 0);
  });
});
