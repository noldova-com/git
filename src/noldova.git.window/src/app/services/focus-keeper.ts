/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../../resources.ts";
import { FocusPlace } from "../models/focus-place.ts";
import { FocusSurvivor } from "../models/focus-survivor.ts";

export class FocusKeeper {
  public static keep(root: HTMLElement): () => void {
    let watching: MutationObserver | null = null;
    const stop = (): void => {
      watching?.disconnect();
      watching = null;
    };
    const pressed = (event: MouseEvent): void => {
      stop();
      const control: HTMLElement | null = root.querySelector<HTMLElement>(Resources.focusedSelector);
      if (Object.isNull(control))
        return;
      const places: readonly FocusPlace[] = FocusKeeper.placesOf(root, control);
      const row: Element | null = control.closest(Resources.focusRowSelector);
      // A key on a button clicks it with no count of presses, so only a pointer press rests on the list; a keyboard press keeps its place.
      const rest: HTMLElement | null = event.detail > 0 ? row?.closest<HTMLElement>(Resources.focusRestSelector) ?? null : null;
      const observer: MutationObserver = new MutationObserver(() => {
        if (control.isConnected)
          return;
        if (document.activeElement !== document.body) {
          stop();
          return;
        }
        // A list leaves no row chosen when the pressed one's row goes, as the row after it is a file the person never picked.
        if (!Object.isNull(row) && !row.isConnected && !Object.isNull(rest) && rest.isConnected && root.contains(rest)) {
          stop();
          rest.focus({ preventScroll: true });
          return;
        }
        const survivor: FocusSurvivor | null = FocusKeeper.survivorOf(places);
        if (Object.isNull(survivor))
          return;
        stop();
        FocusKeeper.focus(survivor.control, survivor.before);
      });
      watching = observer;
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [Resources.disabledAttribute] });
    };
    root.addEventListener("click", pressed, true);
    return () => {
      stop();
      root.removeEventListener("click", pressed, true);
    };
  }

  // A notice goes with all its controls, so outside it the place is where its first one stood: what comes after the notice, not further on.
  private static placesOf(root: HTMLElement, control: HTMLElement): readonly FocusPlace[] {
    const notice: Element | null = control.closest(Resources.focusNoticeSelector);
    const places: FocusPlace[] = [];
    for (let at: Element | null = control.parentElement; !Object.isNull(at); at = at === root ? null : at.parentElement)
      places.push(new FocusPlace(at, FocusKeeper.controlsOf(at).findIndex(t => t === control || (!Object.isNull(notice) && !notice.contains(at) && notice.contains(t)))));
    return places;
  }

  private static survivorOf(places: readonly FocusPlace[]): FocusSurvivor | null {
    for (const place of places) {
      const controls: readonly HTMLElement[] = place.container.isConnected ? FocusKeeper.controlsOf(place.container) : [];
      const at: number = Math.min(place.place, controls.length - 1);
      const survivor: HTMLElement | undefined = controls[at];
      if (!Object.isUndefined(survivor))
        return new FocusSurvivor(survivor, controls.slice(0, at));
    }
    return null;
  }

  private static focus(survivor: HTMLElement, before: readonly HTMLElement[]): void {
    for (const control of [survivor, ...[...before].reverse()]) {
      control.focus();
      if (document.activeElement === control) {
        survivor.focus();
        return;
      }
    }
  }

  private static controlsOf(container: Element): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>(Resources.focusableSelector)];
  }
}
