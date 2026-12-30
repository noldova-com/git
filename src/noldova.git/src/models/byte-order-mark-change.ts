/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type DiffFile, LineKind } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { FileText } from "./file-text.ts";

export class ByteOrderMarkChange {
  // Whether the byte order mark at the file's start, and at most its first line's end, is all the diff changes.
  public static isAllOf(file: DiffFile): boolean {
    const [hunk, ...others] = file.hunks;
    if (Object.isUndefined(hunk) || others.length > 0 || file.truncated || hunk.oldStart !== 1 || hunk.newStart !== 1)
      return false;
    const [removed, added, ...rest] = hunk.lines.filter(t => t.kind !== LineKind.NoNewlineAtEnd);
    if (Object.isUndefined(removed) || Object.isUndefined(added) || rest.length > 0 || hunk.lines.length === Resources.linesWithOneUnended)
      return false;

    return FileText.hasBom(removed.text) !== FileText.hasBom(added.text) && ByteOrderMarkChange.plain(removed.text) === ByteOrderMarkChange.plain(added.text);
  }

  private static plain(text: string): string {
    const marked = FileText.withoutBom(text);

    return marked.endsWith(Resources.carriageReturn) ? marked.slice(0, -Resources.carriageReturn.length) : marked;
  }
}
