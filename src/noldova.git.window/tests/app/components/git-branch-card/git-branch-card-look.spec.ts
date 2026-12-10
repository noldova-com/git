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

import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitBranchCardComponent look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const long: string = "sample/1234-a-branch-whose-name-is-far-too-long-for-the-card-to-show-whole";

  it.each([
    ["short", "main", ThemeMode.Light], ["short", "main", ThemeMode.Dark], ["long", long, ThemeMode.Light], ["long", long, ThemeMode.Dark]
  ] as const)("draws the branch card with a %s name in %s mode", async (kind, branch, mode) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream(`origin/${branch}`, 2, 1, false), { branch }).toJson()
    });
    view.element.style.width = "25rem";
    await view.fixture.whenStable();

    const card: HTMLElement = view.find("nol-git-branch-card");
    await page.screenshot({ element: card, path: `${screenshots}/git-branch-card-${kind}-${mode}.png` });

    expect(card.getBoundingClientRect().width).toBeGreaterThan(0);
  });
});
