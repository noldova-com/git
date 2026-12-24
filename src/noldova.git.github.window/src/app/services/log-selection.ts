/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, ElementRef, inject } from "@angular/core";
import "@noldova/context.core";

import { Resources } from "../../resources.ts";
import { LogPoint } from "../models/log-point.ts";
import { PagePoint } from "../models/page-point.ts";
import type { ShownLog } from "../models/shown-log.ts";

export class LogSelection {
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private log: ShownLog | null = null;
  private from: LogPoint | null = null;
  private to: LogPoint | null = null;
  private pressedAt: LogPoint | null = null;
  private placedFrom: PagePoint | null = null;
  private placedTo: PagePoint | null = null;
  private isPressed: boolean = false;
  private isExtending: boolean = false;
  private isSelecting: boolean = false;

  public constructor() {
    const listening: AbortController = new AbortController();
    const inside: AddEventListenerOptions = { signal: listening.signal };
    const everywhere: AddEventListenerOptions = { capture: true, signal: listening.signal };
    document.addEventListener("pointerdown", t => this.press(t), everywhere);
    document.addEventListener("pointerup", () => this.release(), everywhere);
    document.addEventListener("pointercancel", () => this.release(), everywhere);
    document.addEventListener("selectstart", () => this.begin(), everywhere);
    document.addEventListener("selectionchange", () => this.read(), inside);
    this.host.addEventListener("keydown", t => this.pressKey(t), inside);
    this.host.addEventListener("copy", t => this.copy(t), inside);
    const drawing: MutationObserver = new MutationObserver(() => this.restore());
    drawing.observe(this.host, { childList: true, subtree: true });
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
      drawing.disconnect();
    });
  }

  public show(log: ShownLog | null): void {
    this.log = log;
    this.clear();
  }

  private clear(): void {
    this.from = null;
    this.to = null;
    this.pressedAt = null;
    this.placedFrom = null;
    this.placedTo = null;
  }

  private press(event: PointerEvent): void {
    if (event.button !== 0)
      return;
    this.isPressed = true;
    this.isExtending = event.shiftKey;
    this.isSelecting = event.shiftKey;
  }

  private begin(): void {
    if (!this.isPressed || this.isExtending)
      return;
    this.isSelecting = true;
    this.pressedAt = null;
    this.placedFrom = null;
    this.placedTo = null;
  }

  private release(): void {
    this.isPressed = false;
    if (this.isSelecting)
      this.read();
    this.isSelecting = false;
    this.isExtending = false;
    this.restore();
  }

  private pressKey(event: KeyboardEvent): void {
    const selection: Selection | null = document.getSelection();
    if (Object.isNull(selection) || Object.isNull(this.log) || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== Resources.selectAllKey)
      return;
    event.preventDefault();
    this.selectAll(selection, this.log);
  }

  private selectAll(selection: Selection, log: ShownLog): void {
    this.from = log.start;
    this.to = log.end;
    this.pressedAt = null;
    this.place(selection, log.start, log.end);
  }

  private read(): void {
    const selection: Selection | null = document.getSelection();
    if (Object.isNull(selection) || Object.isNull(this.log))
      return;
    if (selection.rangeCount === 0) {
      this.clear();
      return;
    }
    const range: Range = selection.getRangeAt(0);
    if (!this.isPressed && this.isAround(range)) {
      this.selectAll(selection, this.log);
      return;
    }
    const start: PagePoint = new PagePoint(range.startContainer, range.startOffset);
    const end: PagePoint = new PagePoint(range.endContainer, range.endOffset);
    const isBackward: boolean = selection.anchorNode !== start.node || selection.anchorOffset !== start.offset;
    const anchor: PagePoint = isBackward ? end : start;
    const focus: PagePoint = isBackward ? start : end;
    const isAnchorPlaced: boolean = this.placedFrom?.isAt(anchor) === true;
    if (isAnchorPlaced && this.placedTo?.isAt(focus) === true)
      return;
    const began: LogPoint | null = (this.isExtending ? this.pressedAt : null) ?? this.pointOf(anchor);
    if (!this.host.contains(anchor.node) || range.collapsed && !this.isPressed && !Object.isNull(began)) {
      this.clear();
      this.pressedAt = began;
      return;
    }
    if (range.collapsed && !this.isPressed)
      return;
    if (!isAnchorPlaced && !Object.isNull(began)) {
      this.from = began;
      this.to = null;
    }
    if (!Object.isNull(this.from))
      this.to = this.pointOf(focus) ?? this.edgeBeside(this.log, focus) ?? this.to;
    if (!this.host.contains(focus.node))
      this.restore();
  }

  private restore(): void {
    const selection: Selection | null = document.getSelection();
    if (!Object.isNull(selection) && !Object.isNull(this.from) && !Object.isNull(this.to) && !this.isPressed && this.host.contains(selection.anchorNode))
      this.place(selection, this.from, this.to);
  }

  private place(selection: Selection, from: LogPoint, to: LogPoint): void {
    const lines: readonly HTMLElement[] = this.lines();
    const placedFrom: PagePoint | null = LogSelection.placeOf(from, lines);
    const placedTo: PagePoint | null = LogSelection.placeOf(to, lines);
    if (Object.isNull(placedFrom) || Object.isNull(placedTo))
      return;
    this.placedFrom = placedFrom;
    this.placedTo = placedTo;
    selection.setBaseAndExtent(placedFrom.node, placedFrom.offset, placedTo.node, placedTo.offset);
  }

  private copy(event: ClipboardEvent): void {
    if (Object.isNull(event.clipboardData) || Object.isNull(this.log) || Object.isNull(this.from) || Object.isNull(this.to))
      return;
    const text: string = this.log.textBetween(this.from, this.to);
    if (text.length === 0)
      return;
    event.clipboardData.setData(Resources.plainTextType, text);
    event.preventDefault();
  }

  private isAround(range: Range): boolean {
    const own: Range = this.hostRange();
    return this.host.contains(document.activeElement) && range.compareBoundaryPoints(Range.START_TO_START, own) <= 0
      && range.compareBoundaryPoints(Range.END_TO_END, own) >= 0;
  }

  private edgeBeside(log: ShownLog, point: PagePoint): LogPoint | null {
    const side: number = this.hostRange().comparePoint(point.node, point.offset);
    if (side === 0)
      return null;
    return side < 0 ? log.start : log.end;
  }

  private pointOf(point: PagePoint): LogPoint | null {
    const line: HTMLElement | undefined = this.lines().find(t => t.contains(point.node));
    if (Object.isUndefined(line))
      return null;
    const before: Range = document.createRange();
    before.setStart(LogSelection.textOf(line), 0);
    before.setEnd(point.node, point.offset);
    return new LogPoint(LogSelection.numberOf(line), before.toString().length);
  }

  private lines(): readonly HTMLElement[] {
    return [...this.host.querySelectorAll<HTMLElement>(Resources.logLineSelector)];
  }

  private hostRange(): Range {
    const range: Range = document.createRange();
    range.selectNode(this.host);
    return range;
  }

  private static placeOf(point: LogPoint, lines: readonly HTMLElement[]): PagePoint | null {
    const next: HTMLElement | undefined = lines.find(t => LogSelection.numberOf(t) >= point.line);
    if (!Object.isUndefined(next))
      return new PagePoint(LogSelection.textOf(next), LogSelection.numberOf(next) === point.line ? point.offset : 0);
    const last: HTMLElement | undefined = lines.at(-1);
    return Object.isUndefined(last) ? null : new PagePoint(last, last.childNodes.length);
  }

  private static numberOf(line: HTMLElement): number {
    return Number(line.dataset[Resources.logLineData]);
  }

  private static textOf(line: HTMLElement): Node {
    return [...line.querySelectorAll(Resources.logTextSelector)].flatMap(t => [...t.childNodes]).reduce<Node>((_, t) => t, line);
  }
}
