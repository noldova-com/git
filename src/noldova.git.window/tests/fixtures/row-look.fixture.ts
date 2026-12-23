/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Measures rows that follow one another in a list.
export class RowLook {
  // The kit's height of a one-line row's background, the gap to the next one and its corners, in rem.
  public static readonly kit: readonly number[] = [1.5, 0.125, 0.25];

  // Every height, gap and corner the rows have, each once.
  public static of(rows: Iterable<Element>): readonly number[] {
    const list: readonly Element[] = [...rows];
    const boxes: readonly DOMRect[] = list.map(t => t.getBoundingClientRect());
    return [
      ...new Set(boxes.map(t => RowLook.rem(t.height))),
      ...new Set(boxes.slice(1).map((t, i) => RowLook.rem(t.top - (boxes[i]?.bottom ?? 0)))),
      ...new Set(list.map(t => RowLook.rem(parseFloat(getComputedStyle(t).borderTopLeftRadius))))
    ];
  }

  // Every gap between an open section header and what follows it, each once, in rem.
  public static underHeadersOf(root: ParentNode): readonly number[] {
    const headers: readonly Element[] = [...root.querySelectorAll("nol-section-header:not(.nol-section-header-collapsed)")];
    return [...new Set(headers.flatMap(t => {
      const next: DOMRect | undefined = t.nextElementSibling?.getBoundingClientRect();
      return Object.isUndefined(next) || next.height === 0 ? [] : [RowLook.rem(next.top - t.getBoundingClientRect().bottom)];
    }))];
  }

  // How many of the gaps between the rows a click would be lost in.
  public static lostClicksOf(rows: Iterable<Element>): number {
    const list: readonly Element[] = [...rows];
    return list.slice(1).filter((t, i) => {
      // A point outside the window has no element.
      t.scrollIntoView({ block: "center" });
      const above: DOMRect = list[i]?.getBoundingClientRect() ?? new DOMRect();
      const hit: Element | null = document.elementFromPoint(above.left + above.width / 2, (above.bottom + t.getBoundingClientRect().top) / 2);
      return !list.some(u => u.contains(hit));
    }).length;
  }

  // How far from its row's middle the farthest of the elements stands, in rem, or null when there are none.
  public static offMiddleOf(rows: Iterable<Element>, selector: string): number | null {
    const middleOf = (element: Element): number => {
      const box: DOMRect = element.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const distances: readonly number[] = [...rows].flatMap(t => [...t.querySelectorAll(selector)].map(u => Math.abs(middleOf(u) - middleOf(t))));
    return distances.length === 0 ? null : RowLook.rem(Math.max(...distances));
  }

  private static rem(pixels: number): number {
    return Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  }
}
