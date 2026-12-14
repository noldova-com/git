/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { EditKind, EditTransaction, TextEdit, TextPosition, TextRange, TextSelection, type TextDocument } from "@noldova/code.editor";
import type { DocumentDiff, LineChange } from "@noldova/code.editor.diff";
import { List } from "@noldova/context.collections";

import { Resources } from "../../resources.ts";

export class GitChangeRevert {
  public static of(diff: DocumentDiff, change: LineChange, time: number): EditTransaction {
    // Last lines that come or go take the break before them along; a last line that only changes leaves that break as it is.
    const atEnd: boolean = change.modifiedEnd === diff.modified.lineCount && change.modifiedStart > 0
      && (change.modifiedStart === change.modifiedEnd || change.originalStart === change.originalEnd);
    const start: number = GitChangeRevert.startOf(diff.modified, change.modifiedStart, atEnd);
    const end: number = GitChangeRevert.startOf(diff.modified, change.modifiedEnd, false);
    const text: string = GitChangeRevert.withEndingOf(diff.modified, diff.original.textBetween(GitChangeRevert.startOf(diff.original, change.originalStart, atEnd),
      GitChangeRevert.startOf(diff.original, change.originalEnd, false)));
    const from: TextPosition = diff.modified.positionAt(start);
    const range: TextRange = new TextRange(from, diff.modified.positionAt(end));
    const after: TextPosition = new TextPosition(from.line, from.column);

    return new EditTransaction(new List<TextEdit>([new TextEdit(range, text)]), EditKind.Other, time, new List<TextSelection>([new TextSelection(after, after)]),
      new List<TextSelection>([new TextSelection(after, after)]));
  }

  private static withEndingOf(document: TextDocument, text: string): string {
    const endings: readonly string[] = Array.from({ length: document.lineCount }, (_, i) => document.lineEnding(i)).filter(t => t.length > 0);
    if (endings.length === 0)
      return text;
    const returns: number = endings.filter(t => t === Resources.carriageReturnLineFeed).length;

    return text.replaceAll(Resources.lineBreakPattern, returns * 2 > endings.length ? Resources.carriageReturnLineFeed : Resources.lineFeed);
  }

  private static startOf(document: TextDocument, line: number, before: boolean): number {
    if (before)
      return document.offsetAt(new TextPosition(line - 1, document.lineText(line - 1).length));
    return line < document.lineCount ? document.offsetAt(new TextPosition(line, 0)) : document.length;
  }
}
