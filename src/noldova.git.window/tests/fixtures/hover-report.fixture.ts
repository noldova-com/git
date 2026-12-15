/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DebugElement } from "@angular/core";
import { By } from "@angular/platform-browser";
import "@noldova/context.core";
import { TooltipDirective } from "@noldova/ui.components.angular";
import { PointerFixture } from "@noldova/ui.components.angular/testing";

// Hovers a target as PointerFixture does and, when the hover fails, logs what the page held then: each tooltip shown and the
// anchor it opened from, where the pointer last moved and what it hovers, and the focused element, so a rare failure names its
// cause (#508). It changes nothing the hover does.
export class HoverReport {
  private static readonly pointerEvents: readonly string[] = ["pointerover", "pointermove", "pointerout"];

  private readonly root: DebugElement;
  private lastPointer: string = "no pointer event since the view rendered";
  private readonly record: (event: Event) => void = event => {
    const place: string = event instanceof MouseEvent ? ` at ${String(event.clientX)},${String(event.clientY)}` : "";
    this.lastPointer = `${event.type}${place} on ${HoverReport.describe(event.target)}`;
  };

  public constructor(root: DebugElement) {
    this.root = root;
    for (const type of HoverReport.pointerEvents)
      document.addEventListener(type, this.record, { capture: true, passive: true });
  }

  public stop(): void {
    for (const type of HoverReport.pointerEvents)
      document.removeEventListener(type, this.record, { capture: true });
  }

  public async hoverAsync(target: HTMLElement): Promise<void> {
    try {
      await PointerFixture.hoverAsync(target);
    }
    catch (error) {
      console.error(this.reportFor(target));
      throw error;
    }
  }

  private reportFor(target: HTMLElement): string {
    const tooltips: string[] = [...document.querySelectorAll("nol-tooltip")].map(t => `Tooltip "${t.textContent?.trim() ?? ""}" at ${HoverReport.boxOf(t)}`);
    const anchors: string[] = this.root.queryAll(By.directive(TooltipDirective)).filter(t => t.injector.get(TooltipDirective).isShown)
      .map(t => `Shown tooltip's anchor: ${HoverReport.describe(t.nativeElement)} at ${HoverReport.boxOf(t.nativeElement)}`);
    const hovered: Element | null = [...document.querySelectorAll(":hover")].at(-1) ?? null;

    return [
      `Hovering ${HoverReport.describe(target)} at ${HoverReport.boxOf(target)} failed.`,
      ...(tooltips.length === 0 ? ["No tooltip is in the page."] : tooltips),
      ...(anchors.length === 0 ? ["No tooltip in the view says it is shown."] : anchors),
      `Pointer: last ${this.lastPointer}; it hovers ${HoverReport.describe(hovered)}.`,
      `Focus: ${HoverReport.describe(document.activeElement)}.`
    ].join("\n");
  }

  private static describe(target: EventTarget | null): string {
    if (!(target instanceof Element))
      return Object.isNull(target) ? "nothing" : String(target);
    const classes: string = [...target.classList].map(t => `.${t}`).join("");
    const label: string | null = target.getAttribute("aria-label");

    return `${target.localName}${classes}${Object.isNull(label) ? "" : ` "${label}"`}`;
  }

  private static boxOf(element: Element): string {
    const box: DOMRect = element.getBoundingClientRect();

    return `${String(Math.round(box.left))},${String(Math.round(box.top))} ${String(Math.round(box.width))}x${String(Math.round(box.height))}`;
  }
}
