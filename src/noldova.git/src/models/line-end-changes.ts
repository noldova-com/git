/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type DiffHunk, LineEndChange, LineKind } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { FileText } from "./file-text.ts";

// Tells how line endings changed from git's own diff of a file, where git has already converted the line endings it converts itself.
export class LineEndChanges {
  public static of(hunks: readonly DiffHunk[]): LineEndChange | null {
    const changes = new Set<LineEndChange>();
    const removedReturns = new Set<boolean>();
    const addedReturns = new Set<boolean>();
    for (const hunk of hunks) {
      const withReturn = new Map<string, number>();
      const withoutReturn = new Map<string, number>();
      const isReplacement = [LineKind.Removed, LineKind.Added].every(t => hunk.lines.some(u => u.kind === t));
      for (const [index, line] of hunk.lines.entries()) {
        if ((line.kind !== LineKind.Added && line.kind !== LineKind.Removed) || hunk.lines[index + 1]?.kind === LineKind.NoNewlineAtEnd)
          continue;
        const hasReturn = line.text.endsWith(Resources.carriageReturn);
        // A byte order mark added to the first line, or removed from it, leaves the line's own text.
        const own = (line.oldNumber ?? line.newNumber) === 1 ? FileText.withoutBom(line.text) : line.text;
        const text = hasReturn ? own.slice(0, -Resources.carriageReturn.length) : own;
        const balance = hasReturn ? withReturn : withoutReturn;
        balance.set(text, (balance.get(text) ?? 0) + (line.kind === LineKind.Added ? 1 : -1));
        if (isReplacement)
          (line.kind === LineKind.Added ? addedReturns : removedReturns).add(hasReturn);
      }
      for (const [text, count] of withReturn) {
        const others = withoutReturn.get(text) ?? 0;
        if (count > 0 && others < 0)
          changes.add(LineEndChange.ToCrLf);
        else if (count < 0 && others > 0)
          changes.add(LineEndChange.ToLf);
      }
    }
    if (changes.size > 1)
      return LineEndChange.Mixed;
    const [change] = changes;

    return change ?? LineEndChanges.ofEditedLines(removedReturns, addedReturns);
  }

  // Lines that were all edited pair with none by their text, but still tell when, where lines replaced others, every one before ended one way and every one
  // after the other.
  private static ofEditedLines(removedReturns: ReadonlySet<boolean>, addedReturns: ReadonlySet<boolean>): LineEndChange | null {
    if (removedReturns.size !== 1 || addedReturns.size !== 1 || removedReturns.has(true) === addedReturns.has(true))
      return null;

    return addedReturns.has(true) ? LineEndChange.ToCrLf : LineEndChange.ToLf;
  }
}
