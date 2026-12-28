/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { StatusUpstream } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { BranchCardLayoutCase } from "../../../fixtures/branch-card-layout-case.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";

describe("GitBranchCardComponent look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  it.each([
    new BranchCardLayoutCase("short", ThemeMode.Light, "none", "25rem"), new BranchCardLayoutCase("short", ThemeMode.Dark, "none", "25rem"),
    new BranchCardLayoutCase("long", ThemeMode.Light, "none", "25rem"), new BranchCardLayoutCase("long", ThemeMode.Dark, "none", "25rem")
  ])("draws the branch card with a $kind name in $mode mode", async item => {
    const branch: string = item.branch;
    AppearanceFixture.apply(DefaultTheme.theme, item.mode);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream(`origin/${branch}`, 2, 1, false), { branch }).toJson()
    });
    view.element.style.width = item.width;
    await view.fixture.whenStable();

    const card: HTMLElement = view.find("nol-git-branch-card");
    await page.screenshot({ element: card, path: `${screenshots}/git-branch-card-${item.kind}-${item.mode}.png` });

    expect(card.getBoundingClientRect().width).toBeGreaterThan(0);
    await PointerFixture.hoverAsync(view.find(".name"));
    await KitIcon.expectNeutralAsync(card, ".name .octicon", ".name .chevron");
  });

  it.each(AppearanceFixture.modes)("draws the name's icons in the text's colour under the pointer and while its list is open, and the list's in the icon colour, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.branches": GitFixtures.branches("main", ["main", "release"]).toJson()
    });
    const colorsOf = (): readonly string[] => [getComputedStyle(view.find(".name .octicon")).color, getComputedStyle(view.find(".name .chevron")).color];

    await PointerFixture.hoverAsync(view.find(".name"));
    const hovered: readonly string[] = colorsOf();
    (await AppearanceFixture.parkPointerAsync()).remove();
    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    const opened: readonly string[] = colorsOf();

    const text: string = AppearanceFixture.readColor(DefaultTheme.theme, mode, "text");
    expect([hovered, opened]).toEqual([[text, text], [text, text]]);
    await KitIcon.expectNeutralAsync(view.element, ".item:not(.current, .active) .material-symbols-rounded");
  });
});
