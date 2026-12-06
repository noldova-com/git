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
}
