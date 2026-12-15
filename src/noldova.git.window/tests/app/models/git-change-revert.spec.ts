/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TextDocument, UndoHistory } from "@noldova/code.editor";
import { DocumentDiff, type LineChange } from "@noldova/code.editor.diff";
import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { GitChangeRevert } from "../../../src/app/models/git-change-revert.ts";
import { RevertCase } from "../../fixtures/revert-case.fixture.ts";

describe("GitChangeRevert", () => {
  const revertedAsync = async (item: RevertCase): Promise<readonly string[]> => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText(item.original), TextDocument.fromText(item.modified));
    diff.showsWhitespaceChanges = item.showsWhitespace;
    await diff.settledAsync();
    const history: UndoHistory = new UndoHistory(diff.modified);
    const change: LineChange = diff.changes.get(item.change);
    history.apply(GitChangeRevert.of(diff, change, 0));
    const reverted: string = diff.modified.text();
    history.undo();

    return [reverted, diff.modified.text()];
  };

  it("puts back the original lines of one change in the working tree's text, wherever the change is, and undoes in one step", async () => {
    const cases: readonly RevertCase[] = [
      new RevertCase("a\nb\nc", "a\nB\nc", 0, "a\nb\nc"),
      new RevertCase("a\nb\nc\nd\ne", "a\nB\nc\nD\ne", 1, "a\nB\nc\nd\ne"),
      new RevertCase("a\nc", "a\nb\nc", 0, "a\nc"),
      new RevertCase("a\nb\nc", "a\nc", 0, "a\nb\nc"),
      new RevertCase("a", "a\nb", 0, "a"),
      new RevertCase("a\nb", "a", 0, "a\nb"),
      new RevertCase("a\nb\n", "a\nB\nC\n", 0, "a\nb\n"),
      new RevertCase("a", "b", 0, "a"),
      new RevertCase("a\r\nb\r\nc", "a\r\nB\r\nc", 0, "a\r\nb\r\nc")
    ];

    const results: readonly (readonly string[])[] = await Promise.all(cases.map(t => revertedAsync(t)));

    expect(results).toEqual(cases.map(t => [t.reverted, t.modified]));
  });

  it("puts one change back in a block moved a level deeper, and leaves the lines around it with the whitespace the working tree's text has", async () => {
    const cases: readonly RevertCase[] = [
      new RevertCase("a\nb\nc\n", "  a\n  X\n  c\n", 0, "  a\nb\n  c\n"),
      new RevertCase("a\nb\nc\n", "  a\n  c\n", 0, "  a\nb\n  c\n"),
      new RevertCase("a\nc\n", "  a\n  X\n  c\n", 0, "  a\n  c\n"),
      new RevertCase("a\nb", "  a", 0, "  a\nb"),
      new RevertCase("a", "  a\nX", 0, "  a"),
      new RevertCase("a\nb\nc\nd", "a  \nX\n  c\nY", 1, "a  \nX\n  c\nd")
    ];

    const results: readonly (readonly string[])[] = await Promise.all(cases.map(t => revertedAsync(t)));

    expect(results).toEqual(cases.map(t => [t.reverted, t.modified]));
  });

  it("puts back a change whose sides differ only in spaces, and a reworked block whose lines are paired, and leaves the next change", async () => {
    const [log, total] = ["log(\"sent\");\n", "const total = price * count;\nsend(total);\n"];
    const reworked: string = "const rate = tax(country);\nconst total = price * count * rate;\nsend(total, country);\n";
    const cases: readonly RevertCase[] = [
      new RevertCase("a b\nc\nd\n", "a  b\n  c\nD\n", 0, "a b\n  c\nD\n"),
      new RevertCase("a\nb\nc\n", "  a\nb\nC\n", 0, "a\nb\nC\n", true),
      new RevertCase("a\nb\nc\n", "a  \nb\nC\n", 0, "a\nb\nC\n", true),
      new RevertCase(`${total}${log}end();\n`, `${reworked}${log}finish();\n`, 0, `${total}${log}finish();\n`)
    ];

    const results: readonly (readonly string[])[] = await Promise.all(cases.map(t => revertedAsync(t)));

    expect(results).toEqual(cases.map(t => [t.reverted, t.modified]));
  });

  it("leaves the ending before a changed last line as it is, in a file of mixed endings", async () => {
    const item: RevertCase = new RevertCase("a\nb\nc\r\nd", "a\nb\nc\r\nX", 0, "a\nb\nc\r\nd");

    expect(await revertedAsync(item)).toEqual([item.reverted, item.modified]);
  });

  it("puts the original lines back with the working tree's main line ending, as with core.autocrlf on, where the index has line feeds and the file carriage returns", async () => {
    const cases: readonly RevertCase[] = [
      new RevertCase("a\nb\nc", "a\r\nB\r\nc", 0, "a\r\nb\r\nc"),
      new RevertCase("a\nb\nc\n", "a\r\nc\r\n", 0, "a\r\nb\r\nc\r\n"),
      new RevertCase("a\nb\n", "a\r\n", 0, "a\r\nb\r\n"),
      new RevertCase("a\nb\nc\nd\n", "a\r\nB\r\nc\nd\r\n", 0, "a\r\nb\r\nc\nd\r\n"),
      new RevertCase("a\r\nb\r\nc\r\nd\r\n", "a\nB\nc\r\nd\n", 0, "a\nb\nc\r\nd\n")
    ];

    const results: readonly (readonly string[])[] = await Promise.all(cases.map(t => revertedAsync(t)));

    expect(results).toEqual(cases.map(t => [t.reverted, t.modified]));
  });
});
