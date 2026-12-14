/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { LineGroupKind } from "../enums/line-group-kind.ts";

// Lines of the two sides of a block that stand at one place of it, each range counted from 0 and ending before its end.
export class LineGroup {
  public readonly kind: LineGroupKind;
  public readonly removedStart: number;
  public readonly removedEnd: number;
  public readonly addedStart: number;
  public readonly addedEnd: number;

  public constructor(kind: LineGroupKind, removedStart: number, removedEnd: number, addedStart: number, addedEnd: number) {
    this.kind = kind;
    this.removedStart = removedStart;
    this.removedEnd = removedEnd;
    this.addedStart = addedStart;
    this.addedEnd = addedEnd;
  }
}
