/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class Geometry {
  public static rem(pixels: number): number {
    return Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  }

  public static box(element: Element | null): DOMRect {
    return element?.getBoundingClientRect() ?? new DOMRect();
  }
}
