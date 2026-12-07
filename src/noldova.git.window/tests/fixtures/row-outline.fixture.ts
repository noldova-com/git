/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RowOutline {
  public readonly style: string;
  public readonly width: string;
  public readonly color: string;
  public readonly offset: string;
  public readonly radius: string;
  public readonly outerGap: number;

  public constructor(style: string, width: string, color: string, offset: string, radius: string, outerGap: number) {
    this.style = style;
    this.width = width;
    this.color = color;
    this.offset = offset;
    this.radius = radius;
    this.outerGap = outerGap;
  }

  public static of(element: Element): RowOutline {
    const style: CSSStyleDeclaration = getComputedStyle(element);

    return new RowOutline(style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset, style.borderRadius,
      parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  }

  public static colorOf(color: string, within: Element): string {
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = color;
    within.append(probe);
    const resolved: string = getComputedStyle(probe).color;
    probe.remove();

    return resolved;
  }

  public static clears(row: Element, part: Element): boolean {
    const outer: DOMRect = row.getBoundingClientRect();
    const inner: DOMRect = part.getBoundingClientRect();
    const width: number = parseFloat(getComputedStyle(row).outlineWidth);

    return width > 0 && inner.top >= outer.top + width && inner.bottom <= outer.bottom - width && inner.right <= outer.right - width;
  }

  public static holds(row: Element, part: Element): boolean {
    const outer: DOMRect = row.getBoundingClientRect();
    const inner: DOMRect = part.getBoundingClientRect();

    return inner.width > 0 && inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
  }
}
