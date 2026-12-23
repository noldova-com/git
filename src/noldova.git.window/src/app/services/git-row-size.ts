/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterNextRender, type DestroyRef, signal, type Signal, type WritableSignal } from "@angular/core";

import { Resources } from "../../resources.ts";

// How far apart the rows of a list stand, in pixels: the kit's row height and the gap after it, measured, since both follow the theme and the size of the text.
export class GitRowSize {
  private readonly measured: WritableSignal<number> = signal(Resources.firstRowStrideRem * parseFloat(getComputedStyle(document.documentElement).fontSize));

  public readonly pixels: Signal<number> = this.measured.asReadonly();

  public constructor(host: HTMLElement, destroyed: DestroyRef) {
    afterNextRender(() => {
      const probe: HTMLElement = GitRowSize.probeAt(0);
      host.append(probe);
      const sizes: ResizeObserver = new ResizeObserver(() => this.measure(probe));
      sizes.observe(probe);
      destroyed.onDestroy(() => sizes.disconnect());
    });
  }

  // An element nobody sees, as high as a row with its gap, that many pixels from the start of the element it's added to.
  public static probeAt(pixels: number): HTMLElement {
    const probe: HTMLElement = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.position = "absolute";
    probe.style.insetBlockStart = `${pixels}px`;
    probe.style.inlineSize = "0";
    probe.style.blockSize = Resources.rowStride;
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";

    return probe;
  }

  private measure(probe: HTMLElement): void {
    const pixels: number = probe.getBoundingClientRect().height;
    if (pixels > 0)
      this.measured.set(pixels);
  }
}
