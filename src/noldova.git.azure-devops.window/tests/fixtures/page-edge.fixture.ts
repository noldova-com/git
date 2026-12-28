/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { page } from "vitest/browser";

import "@noldova/context.core";

export class PageEdge {
  private static readonly tint: number = 12;
  private static readonly zooms: readonly number[] = [1, 1.25];
  private static readonly offsets: readonly number[] = [0, 0.25, 0.5, 0.75];

  public static async shownBelowAsync(scroller: HTMLElement, moved: HTMLElement, content: string, depth: number): Promise<readonly string[]> {
    const paint: HTMLStyleElement = document.head.appendChild(document.createElement("style"));
    paint.textContent = `${content} { background: rgb(255, 0, 0) !important; forced-color-adjust: none !important; }`;
    const shown: string[] = [];
    try {
      for (const zoom of PageEdge.zooms)
        for (const offset of PageEdge.offsets) {
          moved.style.zoom = String(zoom);
          moved.style.marginTop = `${offset}px`;
          const count: number = await PageEdge.countAsync(scroller, Math.floor((depth - 1) * zoom));
          if (count > 0)
            shown.push(`${count} pixels at ${offset}px and a zoom of ${zoom}`);
        }
    }
    finally {
      paint.remove();
      moved.style.zoom = "";
      moved.style.marginTop = "";
    }
    return shown;
  }

  private static async countAsync(element: HTMLElement, depth: number): Promise<number> {
    const picture: HTMLImageElement = new Image();
    picture.src = `data:image/png;base64,${await page.screenshot({ element, save: false })}`;
    await picture.decode();
    const canvas: HTMLCanvasElement = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (Object.isNull(context))
      throw new Error("The browser gives no canvas.");
    context.drawImage(picture, 0, 0);
    const lines: number = Math.ceil(depth * devicePixelRatio);
    const data: Uint8ClampedArray = context.getImageData(0, picture.height - lines, picture.width, lines).data;
    let count: number = 0;
    for (let index: number = 0; index < data.length; index += 4)
      if ((data[index] ?? 0) - (data[index + 1] ?? 0) > PageEdge.tint)
        count++;
    return count;
  }
}
