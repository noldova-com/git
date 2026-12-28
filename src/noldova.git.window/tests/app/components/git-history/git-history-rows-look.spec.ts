/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitCommit, GitGraph, GitGraphCommit } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { GitHistoryComponent } from "../../../../src/app/components/git-history/git-history.component.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitHistoryComponent's rows", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const idOf = (commit: number): string => commit.toString(16).padStart(40, "0");
  const commitOf = (index: number, parents: readonly number[]): GitGraphCommit =>
    new GitGraphCommit(new GitCommit(idOf(index), parents.map(idOf), "Sample Author", "2026-11-26T17:30:00Z", `Commit ${index}`), "author@example.com", []);
  const branching: readonly GitGraphCommit[] = [[2, 3], [3], [4], [5], [6, 7], [8], [8], [9], [10], [11], []].map((t, i) => commitOf(i + 1, t));
  const straight: readonly GitGraphCommit[] = Array.from({ length: 200 }, (_, i) => commitOf(i + 1, i === 199 ? [] : [i + 2]));
  const rowsOf = (element: HTMLElement): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
  const listOf = (element: HTMLElement): HTMLElement => element.querySelector<HTMLElement>(".list") ?? element;

  const press = (element: HTMLElement, key: string, times: number): void => {
    for (let step = 0; step < times; step++)
      listOf(element).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  };
  // How far inside the list's top and bottom edges the chosen commit's row stands, in pixels.
  const placeOf = async (element: HTMLElement, commit: number): Promise<readonly number[]> => {
    const chosen = (): HTMLElement | null => element.querySelector<HTMLElement>("[aria-selected=true]");
    await Wait.until(() => chosen()?.getAttribute("aria-posinset") === String(commit) && Geometry.box(chosen()).height > 0);
    const [row, list] = [Geometry.box(chosen()), Geometry.box(listOf(element))];
    return [row.top - list.top, list.bottom - row.bottom];
  };

  const openAsync = async (commits: readonly GitGraphCommit[]): Promise<HTMLElement> => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": new GitGraph(commits, false).toJson(), "git.status": GitFixtures.status().toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "60rem";
    element.style.height = "24rem";
    await Wait.until(() => rowsOf(element).length >= 11);
    return element;
  };

  const openTallAsync = async (height: string): Promise<HTMLElement> => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => void document.documentElement.style.removeProperty("--nol-row-height"));
    const element: HTMLElement = await openAsync(straight);
    document.documentElement.style.setProperty("--nol-row-height", height);
    const stride: number = parseFloat(height) + 0.125;
    await Wait.until(() => Math.abs(Geometry.rem(Geometry.box(element.querySelector(".cdk-virtual-scroll-spacer")).height) - 200 * stride) < 1);
    return element;
  };

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("draws a selected row's and a hovered row's background with the kit's height, gap and corners, as far inside the pane as the sidebar's rows, and the graph's lines"
    + " on through the gaps, with no background behind them, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await openAsync(branching);
    const rows: readonly HTMLElement[] = rowsOf(element);
    const [selected = element, hovered = element] = [rows[5], rows[7]];
    selected.click();
    await Wait.until(() => selected.classList.contains("sel"));
    await page.elementLocator(hovered).hover();
    const colorOf = (color: string): string => {
      const probe: HTMLElement = document.createElement("div");
      probe.style.backgroundColor = color;
      element.append(probe);
      const resolved: string = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return resolved;
    };
    const fillOf = (row: HTMLElement): readonly unknown[] => {
      const fill: CSSStyleDeclaration = getComputedStyle(row, "::before");
      return [Geometry.rem(parseFloat(fill.height)), Geometry.rem(parseFloat(fill.top) + parseFloat(fill.bottom)), Geometry.rem(parseFloat(fill.borderTopLeftRadius)),
        Geometry.rem(parseFloat(fill.left)), Geometry.rem(parseFloat(fill.right) + listOf(element).offsetWidth - listOf(element).clientWidth), fill.backgroundColor];
    };
    const graphs: readonly DOMRect[] = rows.map(t => Geometry.box(t.querySelector(".graph")));

    const inset: number = Geometry.rem(AppearanceFixture.measureLook("content-padding-inline")) - 0.5;
    expect([fillOf(selected), fillOf(hovered)]).toEqual([[...RowLook.kit, inset, inset, colorOf("var(--nol-selected)")], [...RowLook.kit, inset, inset, colorOf("var(--nol-hover)")]]);
    expect(new Set([element, ...rows].map(t => getComputedStyle(t).backgroundColor))).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
    expect(graphs.slice(1).map((t, i) => Geometry.rem(t.top - (graphs[i]?.bottom ?? 0)))).toEqual(graphs.slice(1).map(() => 0));
    expect(RowLook.lostClicksOf(rows)).toBe(0);
    await page.screenshot({ element, path: `${screenshots}/git-history-rows-${mode}.png` });
  });

  it.each(["1.5rem", "1.53rem", "2.2rem"])("scrolls to the row the arrow keys choose, whole and no further than it needs, with the kit's rows %s high, and again once they change", async height => {
    const element: HTMLElement = await openTallAsync(height);

    press(element, "ArrowDown", 60);
    const [, below = -10] = await placeOf(element, 61);
    const offset: number = listOf(element).scrollTop;
    press(element, "ArrowUp", 3);
    const [above = -10] = await placeOf(element, 58);

    expect([below > -1, below < 1, above > -1, listOf(element).scrollTop]).toEqual([true, true, true, offset]);
  });

  it.each(["1.5rem", "1.53rem", "2.2rem"])("keeps the row an arrow key chooses whole in sight after a scroll that ended inside a row, with the kit's rows %s high", async height => {
    const element: HTMLElement = await openTallAsync(height);
    const cut: string[] = [];
    // Presses the key 13 times, each after a scroll that hides 2 to 26 pixels more of the rows on the side the key moves to.
    const passAsync = async (key: string, step: number, from: number): Promise<void> => {
      for (let turn = 1; turn <= 13; turn++) {
        listOf(element).scrollTop -= step * turn * 2;
        press(element, key, 1);
        const place: readonly number[] = await placeOf(element, from + step * turn);
        if (Math.min(...place) <= -1)
          cut.push(`${key} ${turn}: ${place.join(", ")}`);
      }
    };

    press(element, "ArrowDown", 40);
    await placeOf(element, 41);
    await passAsync("ArrowDown", 1, 41);
    press(element, "ArrowUp", 30);
    await placeOf(element, 24);
    await passAsync("ArrowUp", -1, 24);

    expect(cut).toEqual([]);
  });

  it("keeps the chosen row whole in sight in a pane that got lower, and fills one that got higher, while the window's size stays", async () => {
    const element: HTMLElement = await openTallAsync("1.5rem");
    element.style.height = "14rem";
    press(element, "ArrowDown", 40);
    const low: readonly number[] = await placeOf(element, 41);
    element.style.height = "120rem";
    const lastRow = (): number => Math.max(...rowsOf(element).map(t => Geometry.box(t).bottom));

    await Wait.until(() => lastRow() >= Geometry.box(listOf(element)).bottom);

    expect(low.every(t => t > -1)).toBe(true);
  });
});
