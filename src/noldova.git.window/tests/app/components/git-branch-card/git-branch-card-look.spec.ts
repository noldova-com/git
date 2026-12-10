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
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { BranchCardLayoutCase } from "../../../fixtures/branch-card-layout-case.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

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
  });
});
