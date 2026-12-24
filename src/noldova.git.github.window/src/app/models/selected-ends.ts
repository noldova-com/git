/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { PagePoint } from "./page-point.ts";

export class SelectedEnds {
  public readonly start: PagePoint;
  public readonly end: PagePoint;
  public readonly anchor: PagePoint;
  public readonly focus: PagePoint;
  public readonly isBackward: boolean;

  public constructor(selection: Selection, range: Range) {
    this.start = new PagePoint(range.startContainer, range.startOffset);
    this.end = new PagePoint(range.endContainer, range.endOffset);
    this.isBackward = selection.anchorNode !== this.start.node || selection.anchorOffset !== this.start.offset;
    this.anchor = this.isBackward ? this.end : this.start;
    this.focus = this.isBackward ? this.start : this.end;
  }
}
