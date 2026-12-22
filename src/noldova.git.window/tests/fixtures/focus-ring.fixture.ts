/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import "@noldova/context.core";
import { LinkReference, LinkReferenceImage, LinkReferenceMatch } from "@noldova/ui.components.angular";
import type {} from "@vitest/browser-playwright";
import { userEvent } from "vitest/browser";

import { GitLinkReferences } from "../../src/app/services/git-link-references.ts";

export class FocusRing {
  public static readonly whole: string = "cut 0, moved 0 0";
  private static readonly icon: string = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3C/svg%3E";

  // Draws every link, and the first place of the word in a text, as a chip that names it.
  public static provideChips(word: string = ""): () => void {
    return GitLinkReferences.provide({
      referencesFor: () => ({
        find: (_url, text) => signal(new LinkReference(text, "Pull request", new LinkReferenceImage(FocusRing.icon))),
        findText: t => word.length > 0 && t.includes(word) ? [new LinkReferenceMatch(t.indexOf(word), word.length, "https://example.invalid/12")] : []
      }),
      opens: () => false
    });
  }

  // How far the focused link's ring reaches past the boxes that cut it, and how far the text stands from where it is in boxes that leave the ring no room.
  public static async measureAsync(link: HTMLElement): Promise<string> {
    await userEvent.keyboard("{Shift}");
    link.focus();
    const style: CSSStyleDeclaration = getComputedStyle(link);
    if (style.outlineStyle === "none" || Number.parseFloat(style.outlineOffset) <= 0)
      return `no ring outside the letters: ${style.outlineStyle}, room ${style.outlineOffset}`;
    // Forced colors draw it at twice the width.
    const reach: number = Number.parseFloat(style.outlineOffset) + 2 * Number.parseFloat(style.outlineWidth);
    const place: DOMRect = link.getBoundingClientRect();
    const roomy: HTMLElement[] = [];
    let cut: number = 0;
    for (let around: HTMLElement | null = link.parentElement; !Object.isNull(around); around = around.parentElement) {
      const { overflowX, overflowClipMargin } = getComputedStyle(around);
      if (overflowX === "visible" || around === document.body || around === document.documentElement)
        continue;
      const box: DOMRect = around.getBoundingClientRect();
      const room: number = reach - (overflowX === "clip" ? Number.parseFloat(overflowClipMargin.replace("padding-box ", "")) : 0);
      cut = Math.max(cut, box.left - (place.left - room), place.right + room - box.right, box.top - (place.top - room), place.bottom + room - box.bottom);
      if (overflowX === "clip")
        roomy.push(around);
    }
    roomy.forEach(t => t.style.overflow = "hidden");
    const before: DOMRect = link.getBoundingClientRect();
    roomy.forEach(t => t.style.removeProperty("overflow"));
    return `cut ${Math.round(cut * 100) / 100}, moved ${place.left - before.left} ${place.top - before.top}`;
  }
}
