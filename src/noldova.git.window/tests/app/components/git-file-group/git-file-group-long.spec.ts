/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitLongChanges } from "../../../fixtures/git-long-changes.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { RowOutline } from "../../../fixtures/row-outline.fixture.ts";

describe("GitFileGroupComponent with tens of thousands of changes", () => {
  const count: number = 25_000;
  const changes: GitLongChanges = new GitLongChanges(count);
  const paths: readonly string[] = changes.paths;
  const last: string = changes.last;
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it("counts every change, draws only the rows near the screen one row's height apart, and draws and stages the last once scrolled to it", async () => {
    const view: GitViewFixture = await changes.renderAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const first: readonly string[] = rows.paths();
    const tops: readonly number[] = GitLongChanges.topsOf(view);
    view.element.scrollTop = view.element.scrollHeight;
    await view.untilAsync(() => rows.paths().at(-1) === last);
    const box: DOMRect = view.element.getBoundingClientRect();
    const end: DOMRect | undefined = rows.rowOf(last)?.getBoundingClientRect();
    const ends: readonly number[] = GitLongChanges.topsOf(view);

    expect([view.texts("nol-section-header .count"), first[0], first.length < 200, rows.paths().length < 200]).toEqual([[String(count)], paths[0], true, true]);
    expect([...new Set(tops.slice(1).map((t, i) => Math.round((t - (tops[i] ?? 0)) * 1000) / 1000))]).toEqual([1.75]);
    expect([...new Set(ends.slice(1).map((t, i) => Math.round((t - (ends[i] ?? 0)) * 1000) / 1000))]).toEqual([1.75]);
    expect([view.rem((end?.bottom ?? Infinity) - box.bottom) <= 0, view.rem((end?.top ?? 0) - box.top) >= 0]).toEqual([true, true]);

    rows.rowOf(last)?.querySelector<HTMLElement>(".move")?.click();
    await view.untilAsync(() => view.requested("git.stage").length > 0);

    expect(view.requested("git.stage")).toEqual([{ folder: GitFixtures.folder, paths: [last], basedOn: "f1" }]);
  });

  it("moves the keyboard focus row after row past the rows first drawn, keeping the focused row on screen", async () => {
    const view: GitViewFixture = await changes.renderAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const drawn: number = rows.paths().length;
    rows.rowOf(paths[0] ?? "")?.querySelector<HTMLElement>(".name")?.focus();
    for (let step = 0; step < drawn * 6 && changes.focusedIndex() <= drawn; step++)
      await userEvent.keyboard("{Tab}");
    const box: DOMRect = view.element.getBoundingClientRect();
    const focused: DOMRect | undefined = document.activeElement?.closest(".file")?.getBoundingClientRect();

    expect(changes.focusedIndex()).toBeGreaterThan(drawn);
    expect([view.rem((focused?.top ?? 0) - box.top) >= 0, view.rem((focused?.bottom ?? Infinity) - box.bottom) <= 0]).toEqual([true, true]);
  });

  it("keeps the whole of a Tab-focused row's outline inside the scrolled run in forced colours, its outer pixel at the run's edges included", async () => {
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await changes.renderAsync();
    view.find(".move-all").focus();
    await userEvent.keyboard("{Tab}");
    await view.fixture.whenStable();
    const row: HTMLElement = view.find(".run .file");
    const run: DOMRect = view.find(".run").getBoundingClientRect();
    const box: DOMRect = row.getBoundingClientRect();
    const outline: RowOutline = RowOutline.of(row);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-long-forced-colors-focus.png` });

    expect([changes.focusedIndex(), outline.style, outline.width]).toEqual([0, "solid", "2px"]);
    expect([box.left - outline.outerGap - run.left, run.right - box.right - outline.outerGap, box.top - outline.outerGap - run.top].map(t => view.rem(t) >= 0))
      .toEqual([true, true, true]);
  });
});
