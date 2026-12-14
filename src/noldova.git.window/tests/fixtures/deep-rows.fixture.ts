/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

// The rows of a tree of files, each in a folder one deeper than the file before it.
export class DeepRows {
  public static readonly paths: readonly string[] = ["one", "two", "three", "four", "five"]
    .map((_name, index, names) => `${names.slice(0, index + 1).join("/")}/file.ts`);

  // What passes the row's end, or is squeezed out of it: nothing when each part is whole and before the row's padding.
  public static cutOf(row: HTMLElement, parts: string): readonly string[] {
    const end: number = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
    return [...row.querySelectorAll<HTMLElement>(parts)].filter(t => t.getBoundingClientRect().right > end + 0.5 || t.scrollWidth > t.offsetWidth)
      .map(t => `${t.className}: ${String(Math.round(t.getBoundingClientRect().right - end))}px`);
  }

  // How far in from its row each badge starts, in pixels.
  public static startsOf(rows: readonly HTMLElement[]): readonly number[] {
    return rows.map(t => {
      const badge: Element | null = t.querySelector("nol-file-badge");
      return Object.isNull(badge) ? Number.NaN : badge.getBoundingClientRect().left - t.getBoundingClientRect().left;
    });
  }
}
