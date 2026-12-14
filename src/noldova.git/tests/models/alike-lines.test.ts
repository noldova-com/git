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
import { describe, test } from "vitest";

import { AlikeLines } from "../../src/models/alike-lines.ts";
import { ChosenLines } from "../../src/models/chosen-lines.ts";
import { LineGroup } from "../../src/models/line-group.ts";
import { LineGroupKind } from "../../src/enums/line-group-kind.ts";

describe("AlikeLines", () => {
  const groupsOf = (removed: readonly string[], added: readonly string[]): readonly string[] =>
    new AlikeLines(removed, added, new LineGroup(LineGroupKind.Change, 0, removed.length, 0, added.length)).groups
      .map(t => `${t.kind} ${t.removedStart}-${t.removedEnd} ${t.addedStart}-${t.addedEnd}`);
  const writtenOf = (removed: readonly string[], added: readonly string[], chosen: readonly number[], staged: boolean = false): string | null =>
    new ChosenLines([...removed.map(t => `-${t}\n`), ...added.map(t => `+${t}\n`)], new Set(chosen), staged).written;

  test("gives the lines that stand for each other, the lines between them, and what another match as good would join", () => {
    assert.deepEqual(groupsOf(["return read(x);"], ["log(x);", "return read(y);"]), ["Change 0-0 0-1", "Alike 0-1 1-2", "Change 1-1 2-2"]);
    assert.deepEqual(groupsOf(["use(a, b);", "end();"], ["use(a, c);", "use(a, d);"]), ["Unclear 0-2 0-2"]);
    assert.deepEqual(groupsOf(["a();"], ["b();"]), ["Change 0-1 0-1"]);
  });

  test("matches the lines of its change only, counted from the block's start", () => {
    const groups = new AlikeLines(["read(a, b);", "read(a, b);"], ["x", "read(a, c);"], new LineGroup(LineGroupKind.Change, 1, 2, 1, 2)).groups;

    assert.deepEqual(groups.map(t => [t.kind, t.removedStart, t.removedEnd, t.addedStart, t.addedEnd]),
      [[LineGroupKind.Change, 1, 1, 1, 1], [LineGroupKind.Alike, 1, 2, 1, 2], [LineGroupKind.Change, 2, 2, 2, 2]]);
  });

  test("reads a letter of more than one byte as one, as the diff view does", () => {
    const bytesOf = (text: string): string => Buffer.from(text).toString("latin1");

    assert.deepEqual(groupsOf([bytesOf("\u00E9t\u00E9 un")], ["x", bytesOf("\u00E9t\u00EA un")]), ["Change 0-1 0-2"]);
    assert.deepEqual(groupsOf([bytesOf("\u00E9t\u00E9 un a")], ["x", bytesOf("\u00E9t\u00E9 un b")]), ["Change 0-0 0-1", "Alike 0-1 1-2", "Change 1-1 2-2"]);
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

  test("writes nothing when a chosen line's place depends on which of two lines as alike the old one became", () => {
    const [removed, added] = [["use(a, b);"], ["use(a, c);", "use(a, d);"]];

    assert.deepEqual([writtenOf(removed, added, [1]), writtenOf(removed, added, [2]), writtenOf(added, removed, [0], true)], [null, null, null]);
    assert.equal(writtenOf(removed, added, [0, 2]), "use(a, d);\n");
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
    { before: ["return x;"], after: ["log(x);", "return y;"] }
  ])("puts each new line chosen alone where the diff view lines it up, %j", async ({ before, after }) => {
    using diff = new DocumentDiff(TextDocument.fromText(before.join("\n")), TextDocument.fromText(after.join("\n")));
    await diff.settledAsync();
    // The old lines that come before each new line in the view: up to its own one, or all of its section.
    const expected = diff.changes.toArray().flatMap(change => change.sections.toArray().flatMap(section =>
      Array.from({ length: section.modifiedEnd - section.modifiedStart }, (_, index) => {
        const line = section.modifiedStart + index;
        const anchor = change.anchors.toArray().find(t => t.modified === line);
        const place = anchor === undefined ? section.originalEnd : anchor.original + 1;
        return [...before.slice(0, place), after[line], ...before.slice(place), ""].join("\n");
      })));
    const changed = diff.changes.toArray().flatMap(t => Array.from({ length: t.modifiedEnd - t.modifiedStart }, (_, index) => t.modifiedStart + index));

    assert.deepEqual(changed.map(t => writtenOf(before, after, [before.length + t])), expected);
    assert.ok(expected.length > 0);
  });
});
