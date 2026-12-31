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
    if (!current.includes(Resources.carriageReturnLineFeed) && !text.includes(Resources.carriageReturnLineFeed))
      return text;
    const old = FileText.lines(current);
    const lines = FileText.lines(text);
    const kept = LineMatches.of(old.map(FileText.withLineFeeds), lines.map(FileText.withLineFeeds));
    const returns = current.split(Resources.carriageReturnLineFeed).length - 1;
    const useReturns = returns * 2 > current.split(Resources.lineFeed).length - 1;
    return lines.map((line, index) => {
      const position = kept.get(index);
      if (!Object.isUndefined(position))
        return old[position];
      return useReturns ? line.replace(Resources.loneLineFeedEnd, Resources.carriageReturnLineFeed) : line;
    }).join("");
  }

  private static lines(text: string): readonly string[] {
    return text.split(Resources.lineEnds);
  }
}
