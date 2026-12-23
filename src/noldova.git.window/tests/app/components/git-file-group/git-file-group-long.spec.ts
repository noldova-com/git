/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitLongChanges } from "../../../fixtures/git-long-changes.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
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
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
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
    expect([...new Set(tops.slice(1).map((t, i) => Math.round((t - (tops[i] ?? 0)) * 1000) / 1000))]).toEqual([1.625]);
    expect([...new Set(ends.slice(1).map((t, i) => Math.round((t - (ends[i] ?? 0)) * 1000) / 1000))]).toEqual([1.625]);
    expect([view.rem((end?.bottom ?? Infinity) - box.bottom) <= 0, view.rem((end?.top ?? 0) - box.top) >= 0]).toEqual([true, true]);

    rows.rowOf(last)?.querySelector<HTMLElement>(".move")?.click();
    await view.untilAsync(() => view.requested("git.stage").length > 0);

    expect(view.requested("git.stage")).toEqual([{ folder: GitFixtures.folder, paths: [last], basedOn: "f1", progress: expect.any(String) }]);
  });

  it("loses no click between two of a run's rows", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await changes.renderAsync();

    expect(RowLook.lostClicksOf(view.all(".run .name").slice(0, 8))).toBe(0);
  });

  it("draws rows as high as a host sets the kit's row height, a row and 0.125rem apart, and sizes the run by that step", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    document.documentElement.style.setProperty("--nol-row-height", "2rem");
    try {
      const view: GitViewFixture = await changes.renderAsync();
      await view.untilAsync(() => view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height) === count * 2.125);
      const tops: readonly number[] = GitLongChanges.topsOf(view);

      expect([...new Set(tops.slice(1).map((t, i) => Math.round((t - (tops[i] ?? 0)) * 1000) / 1000))]).toEqual([2.125]);
      expect([view.rem(view.find(".file").getBoundingClientRect().height), view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height)])
        .toEqual([2, count * 2.125]);
    }
    finally {
      document.documentElement.style.removeProperty("--nol-row-height");
    }
  });

  it("measures the run's step again once a run first drawn hidden is shown, at the host's row height", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    document.documentElement.style.setProperty("--nol-row-height", "2rem");
    document.body.style.display = "none";
    try {
      const view: GitViewFixture = await GitViewFixture.renderAsync({
        ...GitFixtures.watching, "git.status": GitFixtures.status(paths.map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
      });
      await view.untilAsync(() => view.all(".file").length > 0);
      view.state.fileLayout.set(GitFileLayout.List);
      view.element.style.height = "20rem";
      document.body.style.display = "";
      await view.clickAsync(".more");
      await view.untilAsync(() => view.all(".run .file").length > 2);
      await view.untilAsync(() => view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height) === count * 2.125);

      expect(view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height)).toBe(count * 2.125);
    }
    finally {
      document.body.style.display = "";
      document.documentElement.style.removeProperty("--nol-row-height");
    }
  });

  it("measures the run's step again when the host sets its row height while the run is shown, and again when it takes it away", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    try {
      const view: GitViewFixture = await changes.renderAsync();
      const spacer = (): number => view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height);
      const steps = (): readonly number[] => {
        const tops: readonly number[] = GitLongChanges.topsOf(view);
        return [...new Set(tops.slice(1).map((t, i) => Math.round((t - (tops[i] ?? 0)) * 1000) / 1000))];
      };
      const before: number = spacer();

      document.documentElement.style.setProperty("--nol-row-height", "2rem");
      await view.untilAsync(() => spacer() === count * 2.125);
      const set: readonly number[] = steps();
      document.documentElement.style.removeProperty("--nol-row-height");
      await view.untilAsync(() => spacer() === count * 1.625);

      expect([before, set, steps()]).toEqual([count * 1.625, [2.125], [1.625]]);
    }
    finally {
      document.documentElement.style.removeProperty("--nol-row-height");
    }
  });

  it("keeps the run's step while a shown group is hidden again, and still has it once shown", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    document.documentElement.style.setProperty("--nol-row-height", "2rem");
    try {
      const view: GitViewFixture = await changes.renderAsync();
      const spacer = (): number => view.rem(view.find(".cdk-virtual-scroll-spacer").getBoundingClientRect().height);
      await view.untilAsync(() => spacer() === count * 2.125);

      document.body.style.display = "none";
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      document.body.style.display = "";

      expect(spacer()).toBe(count * 2.125);
    }
    finally {
      document.body.style.display = "";
      document.documentElement.style.removeProperty("--nol-row-height");
    }
  });

  it("moves the keyboard focus row after row across the edge of the rows first drawn, forward and back, keeping the focused row on screen", async () => {
    const view: GitViewFixture = await changes.renderAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const drawn: number = rows.paths().length;
    const steps: number = 60;
    rows.rowOf(paths[drawn - 3] ?? "")?.querySelector<HTMLElement>(".name")?.focus();
    for (let step = 0; step < steps && changes.focusedIndex() < drawn + 3; step++)
      await userEvent.keyboard("{Tab}");
    const forward: number = changes.focusedIndex();
    const ahead: DOMRect | undefined = document.activeElement?.closest(".file")?.getBoundingClientRect();
    for (let step = 0; step < steps && changes.focusedIndex() > drawn - 3; step++)
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    const back: DOMRect | undefined = document.activeElement?.closest(".file")?.getBoundingClientRect();
    const box: DOMRect = view.element.getBoundingClientRect();

    expect([forward, changes.focusedIndex()]).toEqual([drawn + 3, drawn - 3]);
    const gaps: readonly number[] = [ahead, back].flatMap(t => [(t?.top ?? -Infinity) - box.top, box.bottom - (t?.bottom ?? Infinity)]).map(t => Math.round(view.rem(t) * 100) / 100);
    expect(gaps.every(t => t >= 0), `gaps in rem: ${gaps.join(", ")}`).toBe(true);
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
