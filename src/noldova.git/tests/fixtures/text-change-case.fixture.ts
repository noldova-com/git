/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ChangedLines } from "./changed-lines.fixture.ts";

export class TextChangeCase {
  public readonly before: string;
  public readonly after: string;
  public readonly lines: ChangedLines;

  public constructor(before: string, after: string, lines: ChangedLines) {
    this.before = before;
    this.after = after;
    this.lines = lines;
  }
}
