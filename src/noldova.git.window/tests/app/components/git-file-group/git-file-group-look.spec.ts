/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import type { ButtonPlace } from "../../../fixtures/button-place.fixture.ts";
import { GitContrast } from "../../../fixtures/git-contrast.fixture.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("shows a folder row's Discard and Stage at its end on hover and on keyboard focus, placed and filled as a file row's, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const folder: HTMLElement = view.find(".folder-row");
    const file: HTMLElement = view.find(".file");

    const atRest: boolean = GitFileRows.actionsShownOf(folder);
    await PointerFixture.hoverAsync(file);
    const filePlaces: readonly ButtonPlace[] = [rows.placeOf(file, ".discard"), rows.placeOf(file, ".move")];
    const fileFill: string = getComputedStyle(file).backgroundColor;
    await view.leavePointerAsync();
    await view.hovers.hoverAsync(folder);
    const folderPlaces: readonly ButtonPlace[] = [rows.placeOf(folder, ".discard"), rows.placeOf(folder, ".move")];
    const folderFill: string = getComputedStyle(folder).backgroundColor;
    await page.screenshot({ element: view.find("nol-git-file-group"), path: `${screenshots}/git-file-group-folder-actions-${mode}.png` });
    (await AppearanceFixture.parkPointerAsync()).remove();
    const parked: boolean = GitFileRows.actionsShownOf(folder);
    folder.querySelector<HTMLElement>(".folder")?.focus();
    const focused: boolean = GitFileRows.actionsShownOf(folder);

    expect([atRest, parked, focused]).toEqual([false, false, true]);
    expect(folderPlaces).toEqual(filePlaces);
    expect(folderPlaces.map(t => t.centreOffset)).toEqual([0, 0]);
    expect([folderFill, folderFill === getComputedStyle(view.find("nol-git-file-group")).backgroundColor]).toEqual([fileFill, false]);
  });

  it.each(AppearanceFixture.modes)("fills only the row under the pointer, not a row that holds focus, so one row looks hovered at a time, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const view: GitViewFixture = await GitViewFixture.renderAsync({
        ...GitFixtures.watching,
        "git.status": GitFixtures.status(["docs/c.md", "docs/d.md"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
      });
      const folder: HTMLElement = view.find(".folder-row");
      const files: NodeListOf<HTMLElement> = view.find("nol-git-file-group").querySelectorAll<HTMLElement>(".file");
      const first: HTMLElement = files.item(0);
      const second: HTMLElement = files.item(1);
      const rest: string = getComputedStyle(first).backgroundColor;
      folder.querySelector<HTMLElement>(".folder")?.focus();
      first.querySelector<HTMLElement>(".name")?.focus();
      await view.hovers.hoverAsync(second);
      const fills: readonly string[] = [folder, first, second].map(t => getComputedStyle(t).backgroundColor);
      const shown: readonly boolean[] = [GitFileRows.actionsShownOf(first), GitFileRows.actionsShownOf(second)];

      expect([fills[0], fills[1], fills[2] === rest]).toEqual([rest, rest, false]);
      expect(shown).toEqual([true, true]);
    });

  it.each(AppearanceFixture.modes)("keeps every syntax color readable on the context, added and removed lines of an open diff, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/shape.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.diff": GitFixtures.diff("src/shape.ts", ...GitContrast.lines).toJson()
    });
    const row: HTMLElement = view.find("nol-git-file-group li:has(.file)");
    GitFileRows.partOf(row, ".expand").click();
    await view.untilAsync(() => row.querySelectorAll(".diff [class^='token-']").length > 30);
    const lowest: ReadonlyMap<string, number> = GitContrast.lowestOf(row, ".diff > .line:not(.hunk)");
    console.info(`Changes list syntax contrast in ${mode} mode: ${GitContrast.format(lowest)}`);
    await page.screenshot({ element: row, path: `${screenshots}/git-file-group-diff-${mode}.png` });

    expect([...new Set([...lowest.keys()].map(t => t.split(" ")[0]))]).toEqual(["added", "context", "removed"]);
    const backgrounds: readonly (readonly string[])[] = GitContrast.backgroundsOf(row, ".diff > .line");
    expect([backgrounds[0], backgrounds[1]?.includes("rgba(0, 0, 0, 0)")]).toEqual([backgrounds[1], false]);
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = "var(--nol-code-keyword)";
    row.append(probe);
    expect(getComputedStyle(GitFileRows.partOf(row, ".token-keyword")).color).toBe(getComputedStyle(probe).color);
    probe.remove();
    expect([...lowest].filter(([, ratio]) => ratio < 3), GitContrast.format(lowest)).toEqual([]);
    expect([...lowest].filter(([, ratio]) => ratio < 4.5).map(([key]) => key), GitContrast.format(lowest)).toEqual(GitContrast.belowText[mode]);
  });

  it("draws its folder and file rows the kit's tree row height high, and as high as a host sets that height", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const heights = (): readonly number[] => [view.find(".folder"), view.find(".file")].map(t => view.rem(t.getBoundingClientRect().height));
    const kit: readonly number[] = heights();

    view.element.style.setProperty("--nol-tree-row-height", "1.5rem");

    expect([kit, heights()]).toEqual([[1.625, 1.625], [1.5, 1.5]]);
  });
});
