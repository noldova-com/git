/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ConflictKind, FailureCode, FileState, GitCode, LineCounts, LineKind, type StatusEntry } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { ButtonPlace } from "../../../fixtures/button-place.fixture.ts";
import { DeepRows } from "../../../fixtures/deep-rows.fixture.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitContrast } from "../../../fixtures/git-contrast.fixture.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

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
    await userEvent.keyboard("{Shift}");
    folder.querySelector<HTMLElement>(".folder")?.focus();
    const focused: boolean = GitFileRows.actionsShownOf(folder);

    expect([atRest, parked, focused]).toEqual([false, false, true]);
    expect(folderPlaces).toEqual(filePlaces);
    expect(folderPlaces.map(t => t.centreOffset)).toEqual([0, 0]);
    expect([folderFill, folderFill === getComputedStyle(view.find("nol-git-file-group")).backgroundColor]).toEqual([fileFill, false]);
    await KitIcon.expectNeutralAsync(view.element, ".folder .material-symbols-rounded");
  });

  it.each(AppearanceFixture.modes.flatMap(t => [[t, "narrowest", "var(--nol-dock-min-size)"], [t, "usual", "20rem"]] as const))("hides a row's long line "
    + "counts and status letter whole while its two or three buttons show, for the pointer or the keyboard, with its name keeping its place and ending before "
    + "them, in %s mode at a dock's %s width", async (mode, size, width) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const long: string = "a-file-whose-name-runs-on-past-where-the-row-actions-begin.ts";
    const counts: LineCounts = new LineCounts(12345, 6789);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([long, "b.ts"].map(t => GitFixtures.entry(t, FileState.Modified, FileState.Modified, counts))).toJson()
    });
    view.element.style.width = width;
    await view.leavePointerAsync();
    const rows: readonly HTMLElement[] = view.all(".file");
    const boxOf = (row: HTMLElement, selector: string): DOMRect => GitFileRows.partOf(row, selector).getBoundingClientRect();
    const places = (row: HTMLElement): readonly number[] => [boxOf(row, "nol-file-badge").left, boxOf(row, ".path").left, boxOf(row, ".path").right];
    const starts: readonly (readonly number[])[] = rows.map(places);
    const resting: readonly unknown[] = rows.map(t => [GitFileRows.detailsShownOf(t), places(t)]);
    const pointed: unknown[] = [];
    const pointedGaps: number[] = [];
    for (const row of rows) {
      await PointerFixture.hoverAsync(row);
      pointed.push([row.querySelectorAll(".actions button").length, GitFileRows.detailsShownOf(row), places(row)]);
      pointedGaps.push(boxOf(row, ".actions").left - boxOf(row, ".path").right);
    }
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-counts-${size}-${mode}.png` });
    const [clicked, other]: readonly (HTMLElement | undefined)[] = rows;
    await userEvent.click(GitFileRows.partOf(clicked ?? view.element, ".name"));
    await PointerFixture.hoverAsync(other ?? view.element);
    const clickedThenLeft: readonly unknown[] = [clicked?.contains(document.activeElement), GitFileRows.detailsShownOf(clicked ?? view.element)];
    GitFileRows.partOf(clicked ?? view.element, ".name").blur();
    await view.leavePointerAsync();
    const left: readonly unknown[] = rows.map(t => [GitFileRows.detailsShownOf(t), places(t)]);
    await userEvent.keyboard("{Shift}");
    const focused: unknown[] = [];
    for (const row of rows) {
      GitFileRows.partOf(row, ".name").focus();
      focused.push([row.querySelectorAll(".actions button").length, GitFileRows.detailsShownOf(row), places(row)]);
    }

    expect(resting).toEqual(starts.map(t => [[true, true], t]));
    expect(clickedThenLeft).toEqual([true, [true, true]]);
    expect(left).toEqual(resting);
    expect(pointed).toEqual(starts.map((t, i) => [i < 2 ? 2 : 3, [false, false], t]));
    expect(focused).toEqual(pointed);
    expect(pointedGaps.map(t => t > -0.05)).toEqual([true, true, true, true]);
  });

  it.each(AppearanceFixture.modes.flatMap(t => [[t, "narrowest", "var(--nol-dock-min-size)"], [t, "usual", "20rem"]] as const))("says above the rows that only "
    + "line endings changed, and in each row while its whole name fits beside it, otherwise in the row's tooltip, in %s mode at a dock's %s width", async (mode, size, width) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const only: LineCounts = new LineCounts(0, 0, undefined, true);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([
        ...["account", "invoice", "order", "payment", "receipt"].map(t => GitFixtures.entry(`src/${t}.ts`, FileState.Unmodified, FileState.Modified, only)),
        GitFixtures.entry("src/total.ts", FileState.Unmodified, FileState.Modified, new LineCounts(4, 2))
      ]).toJson()
    });
    view.element.style.width = width;
    await view.leavePointerAsync();
    await view.untilAsync(() => !view.find(".restore-formats").matches(":disabled"));
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-line-ends-${size}-${mode}.png` });
    const boxOf = (selector: string): DOMRect => view.find(selector).getBoundingClientRect();
    const [group, text, restore, stage, rows]: readonly DOMRect[] = [".format-note", ".format-note-text", ".restore-formats", ".stage-formats", ".segments"].map(boxOf);
    const middleOf = (box: DOMRect | undefined): number => Geometry.rem(((box?.top ?? 0) + (box?.bottom ?? 0)) / 2);
    const isWrapped: boolean = size === "narrowest";
    const formats: readonly HTMLElement[] = view.all(".file .format");

    expect([Geometry.rem((group?.left ?? 0) - (rows?.left ?? 1)), Geometry.rem((group?.right ?? 0) - (rows?.right ?? 1)), (group?.bottom ?? 1) <= (rows?.top ?? 0)]).toEqual([0, 0, true]);
    expect([text?.left, (isWrapped ? restore : text)?.left]).toEqual([group?.left, group?.left]);
    expect(isWrapped ? (restore?.top ?? 0) >= (text?.bottom ?? 1) : Geometry.rem((group?.right ?? 0) - (stage?.right ?? 1)) === 0).toBe(true);
    expect([middleOf(stage) - middleOf(restore), isWrapped ? 0 : middleOf(restore) - middleOf(text)].map(t => Math.abs(t) <= 0.05)).toEqual([true, true]);
    const isSeen = (part: HTMLElement): boolean => part.getBoundingClientRect().top < (part.parentElement?.getBoundingClientRect().bottom ?? 0);
    const words: HTMLElement = view.find(".file .words");
    const path: HTMLElement = GitFileRows.partOf(words, ".path");
    const strip: number = GitFileRows.partOf(view.find(".file:has(.words)"), ".state").getBoundingClientRect().right - path.getBoundingClientRect().right;
    await PointerFixture.hoverAsync(path);
    await Wait.until(() => !Object.isNull(document.querySelector("nol-tooltip")));
    const actions: DOMRect = view.find(".file:hover .actions").getBoundingClientRect();

    expect([...new Set(formats.map(t => `${t.textContent} ${isSeen(t)}`))]).toEqual([`line endings ${!isWrapped}`]);
    expect(new Set(formats.map(t => t.getBoundingClientRect().right)).size).toBe(1);
    expect(isWrapped || path.scrollWidth <= path.clientWidth).toBe(true);
    expect([strip > 0, path.getBoundingClientRect().right <= actions.left + 0.05]).toEqual([true, true]);
    expect(document.querySelector("nol-tooltip")?.textContent?.trim()).toBe("src/account.ts: line endings");
  });

  it.each(AppearanceFixture.modes)("fills only the row under the pointer, not a row clicked before it that still holds focus, so one row looks hovered at a "
    + "time, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(["docs/c.md", "src/d.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
    });
    const clicked: HTMLElement = view.folderRowOf("docs");
    const hovered: HTMLElement = view.folderRowOf("src");
    const rest: string = getComputedStyle(clicked).backgroundColor;
    await userEvent.click(GitFileRows.partOf(clicked, ".folder"));
    await view.hovers.hoverAsync(hovered);
    const focused: boolean = clicked.contains(document.activeElement);
    const fills: readonly string[] = [clicked, hovered].map(t => getComputedStyle(t).backgroundColor);
    const shown: readonly boolean[] = [GitFileRows.actionsShownOf(clicked), GitFileRows.actionsShownOf(hovered)];

    expect([focused, fills[0], fills[1] === rest]).toEqual([true, rest, false]);
    expect(shown).toEqual([false, true]);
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

  it("moves nothing in a row under the pointer or with the keyboard focus, keeps a conflict's text "
    + "shown and room for every name, and lays its buttons on no icon, name or conflict, in a dock at its narrowest, 17.5rem and 25rem wide", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const long: string = "docs/a-folder-whose-name-runs-on-past-where-the-row-actions-begin/a-file-whose-name-runs-on-past-where-the-row-actions-begin.ts";
    const changed = (path: string, counts: LineCounts | null, staged: FileState = FileState.Unmodified): StatusEntry =>
      GitFixtures.entry(path, staged, FileState.Modified, counts);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([...DeepRows.paths.map(t => changed(t, new LineCounts(3, 1))),
        changed(long, new LineCounts(2, 2), FileState.Modified), changed("docs/b.ts", new LineCounts(1284, 367), FileState.Modified),
        changed("module", null), GitFixtures.entry("c.ts", FileState.Unmodified, FileState.Untracked, new LineCounts(8, 0)),
        GitFixtures.entry("d.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.DeletedByThem)]).toJson()
    });
    await view.leavePointerAsync();
    for (const more of view.all(".more"))
      more.click();
    await view.fixture.whenStable();
    const rows: readonly HTMLElement[] = view.all(".file, .folder-row");
    const body: HTMLElement = view.find(".body");
    const places = (row: HTMLElement): string => {
      const { left, top }: DOMRect = body.getBoundingClientRect();
      const parts: readonly Element[] = [...row.querySelectorAll("nol-file-badge, .material-symbols-rounded, .path, .counts, .kind, .state")]
        .filter(t => Object.isNull(t.closest(".actions")));
      return JSON.stringify([row, ...parts].map(t => t.getBoundingClientRect()).map(t => [t.left - left, t.top - top, t.width, t.height]));
    };
    const covered = (row: HTMLElement): readonly string[] => {
      const start: number = Math.min(...[...row.querySelectorAll(".actions button")].map(t => t.getBoundingClientRect().left));
      return [...row.querySelectorAll("nol-file-badge, .folder > .material-symbols-rounded, .path, .kind")].map(t => [t.className, t.getBoundingClientRect()] as const)
        .filter(([, t]) => t.width > 0 && t.right > start).map(([t]) => `its buttons lie on ${t}`);
    };
    const conflict: HTMLElement = GitFileRows.partOf(view.element, ".kind");
    const widths: readonly string[] = ["var(--nol-dock-min-size)", "17.5rem", "25rem"];
    const buttons: Map<string, Set<number>> = new Map(widths.map(t => [t, new Set()]));
    const faults: string[] = [];
    const note = (width: string, row: HTMLElement, found: readonly string[]): void => void faults.push(...found.map(t => `${width}, ${row.textContent}: ${t}`));
    const clipped = (): readonly string[] => getComputedStyle(conflict).clipPath === "none" ? [] : ["the conflict's text is hidden"];
    const resting: ReadonlyMap<string, readonly string[]> = new Map(widths.map(width => {
      view.element.style.width = width;
      for (const row of rows.filter(t => !t.contains(conflict) && GitFileRows.partOf(t, ".path").getBoundingClientRect().width < 8))
        note(width, row, ["no room for its name"]);
      note(width, conflict, clipped());
      return [width, rows.map(places)];
    }));
    const check = (width: string, index: number, row: HTMLElement): void => {
      const isShown: boolean = GitFileRows.actionsShownOf(row);
      buttons.get(width)?.add(isShown ? row.querySelectorAll(".actions button").length : 0);
      note(width, row, [...isShown ? [] : ["no buttons"], ...places(row) === resting.get(width)?.[index] ? [] : ["moved"], ...covered(row), ...clipped()]);
    };
    for (const [index, row] of rows.entries())
      for (const width of widths) {
        view.element.style.width = width;
        row.scrollIntoView({ block: "nearest" });
        if (!row.matches(":hover"))
          await PointerFixture.hoverAsync(row);
        check(width, index, row);
      }
    await view.leavePointerAsync();
    await userEvent.keyboard("{Shift}");
    for (const width of widths) {
      view.element.style.width = width;
      for (const [index, row] of rows.entries()) {
        row.querySelector<HTMLElement>(".name, .folder")?.focus({ preventScroll: true });
        check(width, index, row);
      }
    }

    expect(faults).toEqual([]);
    expect(rows).toHaveLength(21);
    expect([...buttons.values()]).toEqual(widths.map(() => new Set([1, 2, 3])));
  });

  it("keeps a deep file's counts and status letter whole and in its row at the narrowest dock, with its badge in place while its buttons show, and indents it "
    + "by its whole depth in a wide one", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const counts: LineCounts = new LineCounts(1234, 5678);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(DeepRows.paths.map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified, counts))).toJson()
    });
    view.find(".more").click();
    await Wait.until(() => view.all(".file").length === DeepRows.paths.length);
    // Folders come first, so the deepest file does too.
    const rows: readonly HTMLElement[] = view.all(".file");
    const cut = (): readonly string[] => rows.flatMap(t => DeepRows.cutOf(t, ".counts, .state"));
    const beyond = (): readonly string[] => [...view.element.querySelectorAll<HTMLElement>(":is(.file, .folder-row), :is(.file, .folder-row) *")]
      .filter(t => t.getBoundingClientRect().right > view.element.getBoundingClientRect().right + 0.5).map(t => t.className);
    view.element.style.width = "40rem";
    await view.leavePointerAsync();
    const wide: readonly unknown[] = [DeepRows.startsOf(rows).map(t => view.rem(t)), cut()];
    view.element.style.width = "var(--nol-dock-min-size)";
    const starts: readonly number[] = DeepRows.startsOf(rows);
    const narrow: readonly unknown[] = [cut(), beyond(), rows.map(t => GitFileRows.detailsShownOf(t))];
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-deep.png` });
    const pointed: number[] = [];
    for (const row of rows) {
      await PointerFixture.hoverAsync(row);
      pointed.push(...DeepRows.startsOf([row]));
    }

    await view.leavePointerAsync();
    // A font with wide digits, in a dock where they fit.
    view.element.style.setProperty("--nol-font-sans", "Verdana, \"DejaVu Sans\"");
    view.element.style.fontFamily = "var(--nol-font-sans)";
    view.element.style.width = "calc(var(--nol-dock-min-size) + 1rem)";

    expect(cut()).toEqual([]);
    expect(wide).toEqual([[7.375, 6, 4.625, 3.25, 1.875], []]);
    expect(narrow).toEqual([[], [], rows.map(() => [true, true])]);
    expect([pointed, starts.every((t, i) => i === 0 || t <= (starts[i - 1] ?? 0))]).toEqual([starts, true]);
  });

  it.each(AppearanceFixture.modes)("keeps the indent of the rows as far as their names and buttons fit with it at the narrowest dock, beside a deep "
    + "file whose long counts take its indent, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const small: LineCounts = new LineCounts(3, 1);
    const changed = (path: string, counts: LineCounts | null): StatusEntry => GitFixtures.entry(path, FileState.Unmodified, FileState.Modified, counts);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([
        ...DeepRows.paths.map((t, i) => changed(t, i === DeepRows.paths.length - 1 ? new LineCounts(1234, 5678) : small)), changed("one/two/module", null),
        GitFixtures.entry("one/fresh.ts", FileState.Unmodified, FileState.Untracked, small), changed("main.ts", small)
      ]).toJson()
    });
    view.element.style.width = "var(--nol-dock-min-size)";
    await view.leavePointerAsync();
    view.find(".more").click();
    await Wait.until(() => view.all(".file").length === 8);
    const files: readonly HTMLElement[] = view.all(".file");
    const starts: readonly number[] = DeepRows.startsOf(files).map(t => view.rem(t));
    const folders: readonly number[] = view.all(".folder").map(t => view.rem(parseFloat(getComputedStyle(t).paddingInlineStart)));
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-mixed-${mode}.png` });

    expect(starts.slice(3)).toEqual([0.875, 0.875, 0.875, 0.875, 0.5]);
    expect(folders).toEqual([0.5, 1.5, 1.5, 1.5, 1.5]);
    expect([(starts[0] ?? Number.NaN) < 1.875, files.flatMap(t => DeepRows.cutOf(t, ".counts, .state"))]).toEqual([true, []]);
  });

  it("keeps a conflict's letter in its row at the narrowest dock, its text ending in an ellipsis only where its name and indent have nothing left to "
    + "give", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(["docs/one/two/a.ts", "docs/b.ts", "c.ts"]
        .map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Unmodified, null, ConflictKind.DeletedByThem))).toJson()
    });
    const rows: readonly HTMLElement[] = view.all(".file");
    const cutAt = (width: string): readonly (readonly string[])[] => {
      view.element.style.width = width;
      return [".state", ".kind"].map(t => rows.flatMap(u => DeepRows.cutOf(u, t)).map(u => u.slice(0, u.indexOf(":"))));
    };
    await view.leavePointerAsync();

    expect(cutAt("13rem")).toEqual([[], []]);
    expect(cutAt("8rem")).toEqual([[], ["kind", "kind", "kind"]]);
    expect(cutAt("var(--nol-dock-min-size)")[0]).toEqual([]);
  });

  it.each(AppearanceFixture.modes.flatMap(t => [{ mode: t, count: 1 }, { mode: t, count: 120 }]))("keeps every button of the Staged and Changes headers inside"
    + " the view and within reach at the narrowest dock, with $count changed files, in $mode mode", async ({ mode, count }) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const paths: readonly string[] = Array.from({ length: count }, (_, index) => `file-${index}.ts`);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status(paths.map(t => GitFixtures.entry(t, FileState.Modified, FileState.Modified))).toJson()
    });
    view.element.style.width = "var(--nol-dock-min-size)";
    await view.leavePointerAsync();

    const edges: DOMRect = view.element.getBoundingClientRect();
    const headers: readonly unknown[] = view.all("nol-git-file-group nol-section-header").map(header => {
      header.scrollIntoView({ block: "center" });
      const room: DOMRect = header.getBoundingClientRect();
      const buttons: readonly HTMLElement[] = [...header.querySelectorAll<HTMLElement>("button[nol-icon-button]")];
      const lost: readonly HTMLElement[] = buttons.filter(t => {
        const box: DOMRect = t.getBoundingClientRect();
        return box.width === 0 || box.left < room.left || box.right > Math.min(room.right, edges.right)
          || !t.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      });
      return [buttons.length, lost.map(t => t.className)];
    });
    await page.screenshot({ element: view.element, path: `${screenshots}/git-file-group-narrow-headers-${count}-${mode}.png` });

    expect(headers).toEqual([[2, []], [3, []]]);
  });

  it("gives each half of the gap between a folder's row, its files' rows and the row naming the rest to the row beside it, so no click between them is lost", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(["a", "b", "c", "d"].map(t => GitFixtures.entry(`docs/${t}.md`, FileState.Unmodified, FileState.Modified))).toJson()
    });
    const runs: readonly (readonly Element[])[] = RowLook.runsOf(view.all("nol-git-file-group :is(.folder, .name, .more)"));

    expect(runs.map(t => [t.map(u => u.className), RowLook.lostClicksOf(t)])).toEqual([[["folder", "name", "name", "more"], 0]]);
  });

  it("draws its folder and file rows with the kit's row height, gap and corners, and as high as a host sets that height", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const heights = (): readonly number[] => [view.find(".folder"), view.find(".file")].map(t => view.rem(t.getBoundingClientRect().height));
    const look: readonly number[] = RowLook.of(view.element.querySelectorAll(":is(.folder, .file)"));
    const kit: readonly number[] = heights();
    const under: readonly number[] = RowLook.underHeadersOf(view.element);

    view.element.style.setProperty("--nol-row-height", "2rem");

    expect([look, kit, under, heights()]).toEqual([RowLook.kit, [1.5, 1.5], [0.125], [2, 2]]);
  });

  it.each(AppearanceFixture.modes)("draws the offer to load a row's missing contents in the frame its diff takes once loaded, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    let isLoaded: boolean = false;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("c.md", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.diff": () => isLoaded ? GitFixtures.diff("c.md", new FixtureLine(LineKind.Added, "x")).toJson() : GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing),
      "git.loadDiff": () => {
        isLoaded = true;
        return null;
      }
    });
    const frameOf = (selector: string): readonly unknown[] => {
      const box: DOMRect = view.find(selector).getBoundingClientRect();
      const row: DOMRect = view.find(".file").getBoundingClientRect();
      const style: CSSStyleDeclaration = getComputedStyle(view.find(selector));
      return [view.rem(box.left - row.left), view.rem(row.right - box.right), view.rem(box.top - row.bottom), style.borderTopColor, style.borderTopWidth, style.borderTopLeftRadius,
        style.backgroundColor];
    };

    view.find(".expand").click();
    await view.untilAsync(() => view.all("nol-git-content-missing").length === 1);
    const offer: DOMRect = view.find("nol-git-content-missing").getBoundingClientRect();
    const text: DOMRect = view.find("nol-git-content-missing .text").getBoundingClientRect();
    const offered: readonly unknown[] = frameOf("nol-git-content-missing");
    await page.screenshot({ element: view.find("nol-git-file-group"), path: `${screenshots}/git-file-group-content-missing-${mode}.png` });
    view.find("nol-git-content-missing button").click();
    await view.untilAsync(() => view.all(".diff .added-line").length === 1);

    expect(offered).toEqual(frameOf(".diff"));
    expect(Math.abs(view.rem(text.left - offer.left) - 0.75)).toBeLessThan(0.1);
  });
});
