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
import { CrossedLog } from "../models/crossed-log.ts";
import { LogPoint } from "../models/log-point.ts";
import { PagePoint } from "../models/page-point.ts";
import { SelectedEnds } from "../models/selected-ends.ts";
import type { ShownLog } from "../models/shown-log.ts";
import { PageCopy } from "./page-copy.ts";

export class LogSelection {
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private log: ShownLog | null = null;
  private box: HTMLElement | null = null;
  private outside: PagePoint | null = null;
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
    this.host.addEventListener("copy", t => this.copy(t), everywhere);
    document.addEventListener("copy", t => PageCopy.answer(t), everywhere);
    PageCopy.add(this);
    const drawing: MutationObserver = new MutationObserver(() => this.restore());
    drawing.observe(this.host, { childList: true, subtree: true });
    inject(DestroyRef).onDestroy(() => {
      PageCopy.remove(this);
      listening.abort();
      drawing.disconnect();
    });
  }

  public get isCrossed(): boolean {
    return !Object.isNull(this.outside);
  }

  public get selected(): CrossedLog | null {
    if (Object.isNull(this.log) || Object.isNull(this.box) || Object.isNull(this.from) || Object.isNull(this.to))
      return null;
    return new CrossedLog(this.box, this.log.textBetween(this.from, this.to));
  }

  public show(log: ShownLog | null, box: HTMLElement | null): void {
    this.log = log;
    this.box = box;
    this.clear();
  }

  private clear(): void {
    this.outside = null;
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
    if (!Object.isNull(this.outside))
      this.clear();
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
    this.clear();
    this.from = log.start;
    this.to = log.end;
    this.place(selection, log.start, log.end);
  }

  private read(): void {
    const selection: Selection | null = document.getSelection();
    if (Object.isNull(selection) || Object.isNull(this.log) || Object.isNull(this.box))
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
    const ends: SelectedEnds = new SelectedEnds(selection, range);
    const anchor: PagePoint = ends.anchor;
    const focus: PagePoint = ends.focus;
    if (!this.box.contains(anchor.node)) {
      if (range.intersectsNode(this.box))
        this.cross(this.log, this.box, ends);
      else
        this.clear();
      return;
    }
    if (!Object.isNull(this.outside))
      this.clear();
    const isAnchorPlaced: boolean = this.placedFrom?.isAt(anchor) === true;
    if (isAnchorPlaced && this.placedTo?.isAt(focus) === true)
      return;
    const began: LogPoint | null = (this.isExtending ? this.pressedAt : null) ?? this.pointOf(anchor);
    if (range.collapsed && !this.isPressed && !Object.isNull(began)) {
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
      this.to = this.pointOf(focus) ?? this.edgeBeside(this.log, this.box, focus) ?? this.to;
    this.placedTo = null;
    if (!this.box.contains(focus.node))
      this.restore();
  }

  private cross(log: ShownLog, box: HTMLElement, ends: SelectedEnds): void {
    const edge: LogPoint = ends.isBackward ? log.end : log.start;
    if (this.outside?.isAt(ends.anchor) !== true) {
      this.clear();
      this.outside = ends.anchor;
      this.from = edge;
    }
    if (this.placedTo?.isAt(ends.focus) === true)
      return;
    this.placedTo = null;
    if (box.contains(ends.focus.node))
      this.to = this.pointOf(ends.focus) ?? this.to ?? edge;
    else
      this.to = ends.isBackward ? log.start : log.end;
  }

  private restore(): void {
    const selection: Selection | null = document.getSelection();
    if (Object.isNull(selection) || Object.isNull(this.box) || Object.isNull(this.from) || Object.isNull(this.to) || this.isPressed)
      return;
    if (this.box.contains(Object.isNull(this.outside) ? selection.anchorNode : selection.focusNode))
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
    const base: PagePoint = this.outside ?? placedFrom;
    selection.setBaseAndExtent(base.node, base.offset, placedTo.node, placedTo.offset);
  }

  private copy(event: ClipboardEvent): void {
    if (event.defaultPrevented || this.isCrossed || Object.isNull(event.clipboardData))
      return;
    if (Object.isNull(this.log) || Object.isNull(this.from) || Object.isNull(this.to))
      return;
    const text: string = this.log.textBetween(this.from, this.to);
    if (text.length === 0)
      return;
    event.clipboardData.setData(Resources.plainTextType, text);
    event.preventDefault();
  }

  private isAround(range: Range): boolean {
    const own: Range = LogSelection.rangeOf(this.host);
    return this.host.contains(document.activeElement) && range.compareBoundaryPoints(Range.START_TO_START, own) <= 0
      && range.compareBoundaryPoints(Range.END_TO_END, own) >= 0;
  }

  private edgeBeside(log: ShownLog, box: HTMLElement, point: PagePoint): LogPoint | null {
    const side: number = LogSelection.rangeOf(box).comparePoint(point.node, point.offset);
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

  private static placeOf(point: LogPoint, lines: readonly HTMLElement[]): PagePoint | null {
    const next: HTMLElement | undefined = lines.find(t => LogSelection.numberOf(t) >= point.line);
    if (!Object.isUndefined(next))
      return new PagePoint(LogSelection.textOf(next), LogSelection.numberOf(next) === point.line ? point.offset : 0);
    const last: HTMLElement | undefined = lines.at(-1);
    return Object.isUndefined(last) ? null : new PagePoint(last, last.childNodes.length);
  }

  private static rangeOf(element: HTMLElement): Range {
    const range: Range = document.createRange();
    range.selectNode(element);
    return range;
  }

  private static numberOf(line: HTMLElement): number {
    return Number(line.dataset[Resources.logLineData]);
  }

  private static textOf(line: HTMLElement): Node {
    return [...line.querySelectorAll(Resources.logTextSelector)].flatMap(t => [...t.childNodes]).reduce<Node>((_, t) => t, line);
  }
}
