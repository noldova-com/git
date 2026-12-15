/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { LineMatches } from "./line-matches.ts";

export class FileText {
  public static decode(bytes: Buffer): string | null {
    if (bytes.subarray(0, Resources.binaryProbeBytes).includes(0))
      return null;
    try {
      return new TextDecoder(Resources.utf8Encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return null;
    }
  }

  public static hasBom(text: string): boolean {
    return text.startsWith(Resources.byteOrderMark);
  }

  public static withoutBom(text: string): string {
    return FileText.hasBom(text) ? text.slice(Resources.byteOrderMark.length) : text;
  }

  public static withLineFeeds(text: string): string {
    return text.replaceAll(Resources.carriageReturnLineFeed, Resources.lineFeed);
  }

  // Whether the text is the one a person was shown: the diff document leaves out the byte order mark and keeps its view when only CRLF and LF differ.
  public static isShownAs(text: string | null, shown: string): text is string {
    return !Object.isNull(text) && FileText.withLineFeeds(FileText.withoutBom(text)) === FileText.withLineFeeds(shown);
  }

  public static withEndingsOf(text: string, current: string): string {
    const returns = current.split(Resources.carriageReturnLineFeed).length - 1;
    if (returns * 2 <= current.split(Resources.lineFeed).length - 1)
      return text;
    const lines = FileText.lines(text);
    const kept = LineMatches.of(FileText.lines(current), lines);
    return lines.map((t, i) => kept.has(i) ? t : t.replace(Resources.loneLineFeedEnd, Resources.carriageReturnLineFeed)).join("");
  }

  private static lines(text: string): readonly string[] {
    return text.split(Resources.lineEnds);
  }
}
