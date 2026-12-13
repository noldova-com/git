/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState, LineCounts, LineKind } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { RowFocusStep } from "../../../fixtures/row-focus-step.fixture.ts";
import { RowOutline } from "../../../fixtures/row-outline.fixture.ts";

describe("GitFileGroupComponent's row focus", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      try {
        await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
      }
      finally {
        AppearanceFixture.reset();
      }
    }
  });

  it.each(AppearanceFixture.modes)("outlines a folder or file row whole, its actions included, inset in the accent with the row's radius, when Tab focuses it, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const folder: HTMLElement = view.folderRowOf("docs");
    const file: HTMLElement = view.find(".file");
    const accent: string = RowOutline.colorOf("var(--nol-accent)", view.element);

    view.find(".move-all").focus();
    await userEvent.keyboard("{Tab}");
    await view.fixture.whenStable();
    const folderFocused: boolean = document.activeElement === view.folderRow("docs");
    const folderOutlines: readonly unknown[] = [RowOutline.of(folder), RowOutline.of(view.folderRow("docs")).style];
    const folderHolds: readonly boolean[] = [...[...folder.querySelectorAll(".folder, .actions button")].map(t => RowOutline.holds(folder, t)),
      RowOutline.clears(folder, GitFileRows.partOf(folder, ".actions"))];
    const actionOutlines: RowFocusStep[] = [];
    for (const action of folder.querySelectorAll<HTMLElement>(".actions button")) {
      await userEvent.keyboard("{Tab}");
      await view.fixture.whenStable();
      actionOutlines.push(new RowFocusStep(document.activeElement === action, RowOutline.of(folder).style !== "none"));
    }
    await userEvent.keyboard("{Tab}");
    await view.fixture.whenStable();
    const fileFocused: boolean = document.activeElement === view.fileName("c.md");
    const fileOutlines: readonly unknown[] = [RowOutline.of(file), RowOutline.of(view.fileName("c.md")).style, RowOutline.of(folder).style];
    const fileHolds: readonly boolean[] = [...[...file.querySelectorAll(".name, .actions button")].map(t => RowOutline.holds(file, t)),
      RowOutline.clears(file, GitFileRows.partOf(file, ".actions"))];
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-keyboard-focus-${mode}.png` });

    const outlined: RowOutline = new RowOutline("solid", "1px", accent, "-1px", `${AppearanceFixture.toPixels(0.375)}px`, 0);
    expect([folderFocused, fileFocused]).toEqual([true, true]);
    expect(actionOutlines).toEqual([new RowFocusStep(true, false), new RowFocusStep(true, false)]);
    expect(folderOutlines).toEqual([outlined, "none"]);
    expect(fileOutlines).toEqual([outlined, "none", "none"]);
    expect([...folderHolds, ...fileHolds]).toEqual([true, true, true, true, true, true, true, true, true]);
  });

  it("shows no outline on a row after a mouse click, nor when the app focuses the clicked row again by script", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const folder: HTMLElement = view.folderRowOf("docs");
    const file: HTMLElement = view.find(".file");

    await page.elementLocator(view.fileName("c.md")).click();
    await view.fixture.whenStable();
    const clicked: readonly unknown[] = [document.activeElement === view.fileName("c.md"), RowOutline.of(file).style, RowOutline.of(view.fileName("c.md")).style];
    view.fileName("c.md").blur();
    view.fileName("c.md").focus();
    await view.fixture.whenStable();
    const refocused: readonly unknown[] = [document.activeElement === view.fileName("c.md"), RowOutline.of(file).style];
    await page.elementLocator(view.folderRow("docs")).click();
    await view.fixture.whenStable();
    const folderClicked: readonly unknown[] = [document.activeElement === view.folderRow("docs"), RowOutline.of(folder).style, RowOutline.of(view.folderRow("docs")).style];

    expect([clicked, refocused, folderClicked]).toEqual([[true, "none", "none"], [true, "none"], [true, "none", "none"]]);
  });

  it("shows no outline when the app focuses a row again by script after a key press, where the browser alone would show its focus ring", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const file: HTMLElement = view.find(".file");
    const name: HTMLButtonElement = view.fileName("c.md");

    view.find(".move-all").focus();
    await userEvent.keyboard("{Tab}");
    await view.fixture.whenStable();
    const tabbed: readonly unknown[] = [document.activeElement === name, RowOutline.of(file).style];
    name.blur();
    await view.fixture.whenStable();
    await PointerFixture.hoverAsync(view.find("nol-section-header"));
    name.focus();
    await view.fixture.whenStable();
    const refocused: readonly unknown[] = [document.activeElement === name, name.matches(":focus-visible"), RowOutline.of(file).style, GitFileRows.actionsShownOf(file)];

    expect([tabbed, refocused]).toEqual([[true, "solid"], [true, true, "none", true]]);
  });

  it.each(AppearanceFixture.modes.flatMap(t => [[t, "with"], [t, "without"]]))("leaves a row whose diff a click hid unfilled and unoutlined once the pointer "
    + "is on another row, its focused Hide diff still shown and its long name, %s mode, %s counts, cut where the strip begins, and in forced colours",
  async (mode, counted) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const name: string = "a-file-whose-name-runs-on-past-where-the-row-actions-begin.ts";
    const counts: LineCounts | null = counted === "with" ? new LineCounts(2, 1) : null;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry(name, FileState.Unmodified, FileState.Modified, counts),
        GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.diff": GitFixtures.diff(name, new FixtureLine(LineKind.Added, "one")).toJson()
    });
    view.element.style.width = "18rem";
    await view.fixture.whenStable();
    const rows: NodeListOf<HTMLElement> = view.find("nol-git-file-group").querySelectorAll<HTMLElement>(".file");
    const clicked: HTMLElement = rows.item(0);
    const hovered: HTMLElement = rows.item(1);
    const rest: string = getComputedStyle(clicked).backgroundColor;
    const toggle: HTMLElement = GitFileRows.partOf(clicked, ".expand");
    const button: HTMLElement = GitFileRows.partOf(clicked, ".name");
    const under: readonly HTMLElement[] = [...clicked.querySelectorAll<HTMLElement>(".path, .counts, .state")];
    const places = (): readonly number[] => under.flatMap(t => [t.getBoundingClientRect().left, t.getBoundingClientRect().right]);
    const resting: readonly unknown[] = [getComputedStyle(button).clipPath, places()];
    await PointerFixture.hoverAsync(clicked);
    await userEvent.click(toggle);
    await view.untilAsync(() => clicked.classList.contains("open"));
    await userEvent.click(toggle);
    await view.untilAsync(() => !clicked.classList.contains("open"));
    await PointerFixture.hoverAsync(hovered);
    const looks: readonly unknown[] = [document.activeElement === toggle, getComputedStyle(clicked).backgroundColor, GitFileRows.actionsShownOf(clicked),
      getComputedStyle(hovered).backgroundColor === rest];
    const strip: DOMRect = GitFileRows.partOf(clicked, ".actions").getBoundingClientRect();
    const cut: number = Number(/^inset\([\d.]+px ([\d.]+)px/u.exec(getComputedStyle(button).clipPath)?.[1] ?? Number.NaN);
    const shownTo: number = button.getBoundingClientRect().right - cut;
    const reaching: readonly boolean[] = under.map(t => t.getBoundingClientRect().right > strip.left);
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    const outlines: readonly string[] = [RowOutline.of(clicked).style, RowOutline.of(hovered).style];

    expect(looks).toEqual([true, rest, true, false]);
    expect([resting[0], places(), reaching.every(Boolean), reaching.length]).toEqual(["none", resting[1], true, counted === "with" ? 3 : 2]);
    expect(Math.abs(shownTo - strip.left)).toBeLessThan(1);
    expect(outlines).toEqual(["none", "dashed"]);
  });

  it("outlines a row Tab focuses in Highlight, twice the border's width, in forced colours", async () => {
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const file: HTMLElement = view.find(".file");

    view.find(".move-all").focus();
    await userEvent.keyboard("{Tab}");
    await view.fixture.whenStable();
    const outline: RowOutline = RowOutline.of(file);

    expect([document.activeElement === view.fileName("c.md"), outline.style, outline.width, outline.color, outline.offset])
      .toEqual([true, "solid", "2px", RowOutline.colorOf("Highlight", view.element), "-1px"]);
  });
});
