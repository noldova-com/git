/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../../resources.ts";
import type { CrossedLog } from "../models/crossed-log.ts";
import { PagePoint } from "../models/page-point.ts";
import { SelectedEnds } from "../models/selected-ends.ts";
import type { LogSelection } from "./log-selection.ts";

export class PageCopy {
  private static readonly selections: Set<LogSelection> = new Set();

  public static add(selection: LogSelection): void {
    PageCopy.selections.add(selection);
  }

  public static remove(selection: LogSelection): void {
    PageCopy.selections.delete(selection);
  }

  public static answer(event: ClipboardEvent): void {
    const selection: Selection | null = document.getSelection();
    if (event.defaultPrevented || Object.isNull(event.clipboardData) || Object.isNull(selection) || selection.rangeCount === 0)
      return;
    const selections: readonly LogSelection[] = [...PageCopy.selections];
    if (!selections.some(t => t.isCrossed))
      return;
    const logs: readonly CrossedLog[] = selections.map(t => t.selected).filter(t => !Object.isNull(t));
    event.clipboardData.setData(Resources.plainTextType, PageCopy.textOf(selection, logs));
    event.preventDefault();
  }

  private static textOf(selection: Selection, logs: readonly CrossedLog[]): string {
    const ends: SelectedEnds = new SelectedEnds(selection, selection.getRangeAt(0));
    const pieces: string[] = [];
    let from: PagePoint = ends.start;
    for (const log of [...logs].sort((one, other) => one.orderTo(other))) {
      const around: Range = document.createRange();
      around.selectNode(log.box);
      pieces.push(PageCopy.shownBetween(selection, from, new PagePoint(around.startContainer, around.startOffset)), log.text);
      from = new PagePoint(around.endContainer, around.endOffset);
    }
    pieces.push(PageCopy.shownBetween(selection, from, ends.end));
    selection.setBaseAndExtent(ends.anchor.node, ends.anchor.offset, ends.focus.node, ends.focus.offset);
    return pieces.filter(t => t.length > 0).join(Resources.logLineSeparator);
  }

  private static shownBetween(selection: Selection, from: PagePoint, to: PagePoint): string {
    const range: Range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
    return selection.toString().replaceAll(Resources.outerLineBreaks, "");
  }
}
