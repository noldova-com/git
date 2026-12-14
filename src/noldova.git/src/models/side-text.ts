/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

// A side of a diff, split into lines as the window's diff view splits it: at each CRLF, CR or LF, with an empty last line after a final break.
export class SideText {
  public readonly text: string;
  private readonly starts: readonly number[];
  private readonly ends: readonly number[];

  public constructor(text: string) {
    const breaks = [...text.matchAll(Resources.anyLineBreakPattern)];
    this.text = text;
    this.starts = [0, ...breaks.map(t => t.index + t[0].length)];
    this.ends = [...breaks.map(t => t.index), text.length];
  }

  public get lineCount(): number {
    return this.starts.length;
  }

  public startOf(line: number): number {
    return this.starts[line] ?? this.text.length;
  }

  public endOf(line: number): number {
    return this.ends[line] ?? this.text.length;
  }
}
