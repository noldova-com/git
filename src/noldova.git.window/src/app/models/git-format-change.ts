/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { LineCounts, LineEndChange } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

// What a change did to a file besides its lines' text: its line ends, its byte order mark and its executable bit, each null when it stayed.
export class GitFormatChange {
  public readonly lineEnds: LineEndChange | null;
  public readonly byteOrderMark: boolean | null;
  public readonly executable: boolean | null;

  public constructor(lineEnds: LineEndChange | null, byteOrderMark: boolean | null, executable: boolean | null) {
    this.lineEnds = lineEnds;
    this.byteOrderMark = byteOrderMark;
    this.executable = executable;
  }

  // One sentence for each, the only one saying that nothing else changed when no line's text did.
  public noteOf(isOnly: boolean): string | null {
    const parts: readonly string[] = [
      ...Object.isNull(this.lineEnds) ? [] : [Resources.lineEndChanges[this.lineEnds]],
      ...Object.isNull(this.byteOrderMark) ? [] : [this.byteOrderMark ? Resources.markAddedNote : Resources.markRemovedNote],
      ...Object.isNull(this.executable) ? [] : [this.executable ? Resources.executableAddedNote : Resources.executableRemovedNote]
    ];
    if (parts.length === 0)
      return null;

    return isOnly && parts.length === 1 ? Resources.formatOnlyChange(parts.join("")) : parts.map(t => Resources.formatChangeSentence(t)).join(" ");
  }

  // The words a row shows in the place of its counts when no line's text changed, or null when it has counts to show.
  public static rowTextOf(counts: LineCounts | null, executable: boolean | null): string | null {
    if (Object.isNull(counts) || counts.added > 0 || counts.removed > 0)
      return null;
    const words: readonly string[] = [
      ...counts.lineEnds ? [Resources.lineEndsText] : [],
      ...counts.byteOrderMark ? [Resources.byteOrderMarkText] : [],
      ...Object.isNull(executable) ? [] : [Resources.executableText]
    ];

    return words.length === 0 ? null : words.join(Resources.wordsSeparator);
  }
}
