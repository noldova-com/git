/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { ConflictLook } from "../../../fixtures/conflict-look.fixture.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";

describe("GitConflictDetailComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("gives the merge the document's width and lays the Conflict view out at the dock's width with its text on one edge and its note at the foot, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const { document: screen, view } = await ConflictLook.renderDetailAsync("21rem");
      const host: DOMRect = Geometry.box(view);
      const starts: readonly number[] = [".detail-title", ".base .checklist-title", ".base-text", ".checklist .checklist-title", ".markers", ".detail-note"]
        .map(t => Geometry.rem(Geometry.box(ConflictLook.find(view, t)).left - host.left));

      expect([screen.querySelectorAll("aside").length, Geometry.rem(Geometry.box(screen).right - Geometry.box(screen.querySelector(".sides")).right)]).toEqual([0, 0.25]);
      expect(starts).toEqual(starts.map(() => RightEdge.contentInset()));
      expect([Geometry.rem(Geometry.box(ConflictLook.find(view, ".detail-title")).top - host.top), Geometry.rem(host.bottom - Geometry.box(ConflictLook.find(view, ".detail-note")).bottom),
        Geometry.rem(host.right - Geometry.box(ConflictLook.find(view, ".base-text")).right)]).toEqual([0.75, 0.75, RightEdge.contentInset()]);
      expect([view.scrollWidth <= view.clientWidth, getComputedStyle(view).backgroundColor, getComputedStyle(ConflictLook.find(view, ".detail-title")).color,
        getComputedStyle(ConflictLook.find(view, ".base-text")).borderTopColor, getComputedStyle(ConflictLook.find(view, ".markers .file-icon")).color])
        .toEqual([true, "rgba(0, 0, 0, 0)", ConflictLook.color("var(--nol-text-strong)"), ConflictLook.color("var(--nol-card-border)"), ConflictLook.color("var(--nol-warning)")]);
      await page.screenshot({ element: view, path: `${screenshots}/git-conflict-detail-${mode}.png` });
      await page.screenshot({ element: screen, path: `${screenshots}/git-conflicts-without-detail-${mode}.png` });
    });

  it.each(AppearanceFixture.modes)("keeps a narrow Conflict view inside its width, scrolling the base's long line in its own box with its scroller at the box's border and its text"
    + " 0.5rem in and 0.25rem down, and wrapping the check, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const { view } = await ConflictLook.renderDetailAsync("13rem");
    const base: HTMLElement = ConflictLook.find(view, ".base-text");
    const scroller: HTMLElement = ConflictLook.find(base, ".nol-code-editor-scroller");
    const check: HTMLElement = ConflictLook.find(view, ".markers .check-text");
    const outer: DOMRect = Geometry.box(base);
    const inner: DOMRect = new DOMRect(outer.left + base.clientLeft, outer.top + base.clientTop, base.clientWidth, base.clientHeight);
    const edges: DOMRect = Geometry.box(scroller);
    const line: DOMRect = Geometry.box(base.querySelector(".nol-code-editor-line"));

    expect([Geometry.rem(edges.left - inner.left), Geometry.rem(inner.right - edges.right), Geometry.rem(edges.top - inner.top), Geometry.rem(inner.bottom - edges.bottom),
      Geometry.rem(line.left - inner.left), Geometry.rem(line.top - inner.top)]).toEqual([0, 0, 0, 0, 0.5, 0.25]);
    expect([view.scrollWidth <= view.clientWidth, scroller.scrollWidth > scroller.clientWidth, Geometry.rem(Geometry.box(view).right - Geometry.box(base).right),
      Geometry.rem(Geometry.box(view).right - Geometry.box(check).right)
        >= RightEdge.contentInset() - 0.001, Geometry.box(check).height > parseFloat(getComputedStyle(check).lineHeight)])
      .toEqual([true, true, RightEdge.contentInset(), true, true]);
    await page.screenshot({ element: view, path: `${screenshots}/git-conflict-detail-narrow-${mode}.png` });
  });
});
