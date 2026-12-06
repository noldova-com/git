/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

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

  public static withEndingsOf(text: string, current: string): string {
    const returns = current.split(Resources.carriageReturnLineFeed).length - 1;
    if (returns * 2 <= current.split(Resources.lineFeed).length - 1)
      return text;
    const lines = FileText.lines(text);
    const old = FileText.lines(current);
    let start = 0;
    while (start < lines.length && lines[start] === old[start])
      start++;
    let end = 0;
    while (end < lines.length - start && end < old.length - start && lines[lines.length - 1 - end] === old[old.length - 1 - end])
      end++;
    const changed = lines.slice(start, lines.length - end).map(t => t.replace(Resources.loneLineFeedEnd, Resources.carriageReturnLineFeed));
    return [...lines.slice(0, start), ...changed, ...lines.slice(lines.length - end)].join("");
  }

  private static lines(text: string): readonly string[] {
    return text.split(Resources.lineEnds);
  }
}
