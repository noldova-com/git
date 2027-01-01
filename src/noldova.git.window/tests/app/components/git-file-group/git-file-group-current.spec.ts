/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, signal, type WritableSignal } from "@angular/core";
import type { ComponentFixture } from "@angular/core/testing";
import "@noldova/context.core";
import { FileState, GitFileTexts, LineCounts, type StatusEntry } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFailed, onTestFinished } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import type { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitDiffPages } from "../../../../src/app/services/git-diff-pages.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitLongChanges } from "../../../fixtures/git-long-changes.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { RowOutline } from "../../../fixtures/row-outline.fixture.ts";

describe("GitFileGroupComponent's row of the diff in the active tab", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(() => AppearanceFixture.reset());

  // A tab of the window that shows the diff of the file it's given, or no diff.
  const tab = (): WritableSignal<GitDiffTarget | null> => {
    const shown: WritableSignal<GitDiffTarget | null> = signal<GitDiffTarget | null>(null);
    onTestFinished(GitDiffPages.follow(computed(() => shown() ?? targetOf("")), computed(() => !Object.isNull(shown())), () => null, async () => true));

    return shown;
  };
  const targetOf = (path: string, staged: boolean = false, folder: string = GitFixtures.folder): GitDiffTarget => new GitDiffTarget(folder, path, staged);
  // Each marked row's group and path; a row is marked for the eye and for a screen reader alike.
  const marked = (view: GitViewFixture): readonly string[] => {
    const rows: readonly HTMLElement[] = view.all(".file.current");
    const spoken: readonly (HTMLElement | null)[] = view.all(".file [aria-current='true']").map(t => t.closest<HTMLElement>(".file"));

    return rows.filter((t, i) => t === spoken[i] && rows.length === spoken.length)
      .map(t => `${t.closest(".segments")?.getAttribute("aria-label")}: ${t.querySelector(".visually-hidden")?.textContent}`);
  };
  const render = (entries: () => readonly StatusEntry[]): Promise<GitViewFixture> => GitViewFixture.renderAsync({
    ...GitFixtures.watching, "git.status": () => GitFixtures.status(entries()).toJson(),
    "git.fileTexts": new GitFileTexts("docs/c.md", "one\n", "two\n", false, false).toJson()
  });

  it("marks the row a click opened once its diff document is the active one, and no row once the document is closed", async () => {
    const view: GitViewFixture = await render(() => [GitFileRows.changed("docs/c.md"), GitFileRows.changed("src/a.ts")]);
    view.context.allow("openDocument");

    const before: readonly string[] = marked(view);
    view.fileName("docs/c.md").click();
    const opened: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    await view.fixture.whenStable();
    const shown: readonly string[] = marked(view);
    opened.destroy();
    await view.fixture.whenStable();

    expect([before, shown, marked(view)]).toEqual([[], ["Changes: docs/c.md"], []]);
  });

  it("follows the active tab in the tree and in the list, tells a file's staged diff from its other one, and marks nothing for another repository "
    + "or a clean file", async () => {
    const both: StatusEntry = GitFixtures.entry("docs/c.md", FileState.Modified, FileState.Modified);
    const view: GitViewFixture = await render(() => [both, GitFileRows.changed("src/a.ts")]);
    const tabs: readonly WritableSignal<GitDiffTarget | null>[] = [tab(), tab()];
    const steps: readonly (readonly (GitDiffTarget | null)[])[] = [
      [targetOf("src/a.ts"), null], [null, targetOf("docs/c.md", true)], [targetOf("docs/c.md"), null], [null, targetOf("docs/c.md", false, "/other")],
      [targetOf("docs/clean.md"), null], [null, null]
    ];
    const seen: unknown[] = [];

    for (const layout of [GitFileLayout.Tree, GitFileLayout.List]) {
      view.state.fileLayout.set(layout);
      for (const step of steps) {
        tabs.forEach((t, i) => t.set(step[i] ?? null));
        await view.fixture.whenStable();
        seen.push(marked(view));
      }
    }

    const expected: readonly (readonly string[])[] = [["Changes: src/a.ts"], ["Staged: docs/c.md"], ["Changes: docs/c.md"], [], [], []];
    expect(seen).toEqual([...expected, ...expected]);
  });

  it("moves the mark to the file's new row once it's staged or unstaged while the tab still shows its diff", async () => {
    let entry: StatusEntry = GitFileRows.changed("docs/c.md");
    const view: GitViewFixture = await render(() => [entry]);
    tab().set(targetOf("docs/c.md"));
    await view.fixture.whenStable();
    const seen: unknown[] = [marked(view)];

    for (const next of [GitFileRows.staged("docs/c.md"), GitFileRows.changed("docs/c.md")]) {
      entry = next;
      await view.state.refreshAsync();
      await view.fixture.whenStable();
      seen.push(marked(view));
    }

    expect(seen).toEqual([["Changes: docs/c.md"], ["Staged: docs/c.md"], ["Changes: docs/c.md"]]);
  });

  it("scrolls to the row only for a diff opened another way than by a click in the list, also after a click on the row whose diff "
    + "is already open", async () => {
    const paths: readonly string[] = Array.from({ length: 60 }, (_, t) => `f${String(t).padStart(2, "0")}.ts`);
    const view: GitViewFixture = await render(() => paths.map(t => GitFileRows.changed(t)));
    view.context.allow("openDocument");
    view.element.style.height = "20rem";
    view.find(".more").click();
    await view.fixture.whenStable();
    const shown: WritableSignal<GitDiffTarget | null> = tab();
    const isInView = (path: string): boolean => {
      const row: DOMRect = view.fileName(path).getBoundingClientRect();
      const pane: DOMRect = view.element.getBoundingClientRect();
      return row.top >= pane.top - 1 && row.bottom <= pane.bottom + 1;
    };
    const showAsync = async (path: string | null): Promise<void> => {
      shown.set(Object.isNull(path) ? null : targetOf(path));
      await view.fixture.whenStable();
    };

    await showAsync("f50.ts");
    const outside: readonly unknown[] = [isInView("f50.ts"), marked(view)];
    view.element.scrollTop = 0;
    view.fileName("f55.ts").click();
    await showAsync(null);
    await showAsync("f55.ts");
    const clicked: readonly unknown[] = [view.element.scrollTop, marked(view)];
    await view.state.refreshAsync();
    await view.fixture.whenStable();
    const refreshed: number = view.element.scrollTop;
    view.fileName("f55.ts").click();
    await view.fixture.whenStable();
    const clickedAgain: number = view.element.scrollTop;
    await showAsync(null);
    await showAsync("f55.ts");

    expect([outside, clicked, refreshed, clickedAgain, isInView("f55.ts")]).toEqual([[true, ["Changes: f50.ts"]], [0, ["Changes: f55.ts"]], 0, 0, true]);
  });

  it("lists the open diff's row among a long list's first ones once the file is staged or unstaged into it, without scrolling", async () => {
    const others: readonly string[] = ["a.ts", "b.ts", "c.ts"];
    const steps: readonly (readonly StatusEntry[])[] = [
      [...others.map(t => GitFileRows.staged(t)), GitFileRows.changed("z.ts")], [...others, "z.ts"].map(t => GitFileRows.staged(t)),
      [...others.map(t => GitFileRows.changed(t)), GitFileRows.staged("z.ts")], [...others, "z.ts"].map(t => GitFileRows.changed(t))
    ];
    const changes: WritableSignal<readonly StatusEntry[]> = signal(steps[0] ?? []);
    const view: GitViewFixture = await render(() => changes());
    view.element.style.height = "12rem";
    tab().set(targetOf("z.ts"));
    await view.fixture.whenStable();
    view.element.scrollTop = 0;
    const seen: unknown[] = [];

    for (const step of steps) {
      changes.set(step);
      await view.state.refreshAsync();
      await view.fixture.whenStable();
      seen.push([marked(view), view.all(".more").map(t => t.textContent?.trim()), view.element.scrollTop]);
    }

    const more: readonly string[] = [Resources.formatMoreFiles(1)];
    expect(seen).toEqual([[["Changes: z.ts"], [], 0], [["Staged: z.ts"], more, 0], [["Staged: z.ts"], [], 0], [["Changes: z.ts"], more, 0]]);
  });

  it("lists the row of a diff that was open before the view, keeps it listed once a click opens another, and gives its place to the next one hidden",
    async () => {
    const shown: WritableSignal<GitDiffTarget | null> = tab();
    shown.set(targetOf("e.ts"));
    const view: GitViewFixture = await render(() => ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"].map(t => GitFileRows.changed(t)));
    const rows: GitFileRows = new GitFileRows(view);
    const seen: unknown[] = [[marked(view), rows.paths()]];

    for (const path of ["a.ts", "d.ts"]) {
      shown.set(targetOf(path));
      await view.fixture.whenStable();
      seen.push([marked(view), rows.paths()]);
    }

    expect(seen).toEqual([[["Changes: e.ts"], ["a.ts", "b.ts", "e.ts"]], [["Changes: a.ts"], ["a.ts", "b.ts", "e.ts"]],
      [["Changes: d.ts"], ["a.ts", "b.ts", "d.ts"]]]);
  });

  it("scrolls a run of hundreds of rows to one it hadn't drawn", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await new GitLongChanges(600).renderAsync();
    const path: string = "f00400.ts";

    tab().set(targetOf(path));
    await view.untilAsync(() => marked(view).length > 0);

    const row: DOMRect = view.find(".file.current").getBoundingClientRect();
    const pane: DOMRect = view.element.getBoundingClientRect();
    expect([marked(view), row.top >= pane.top - 1, row.bottom <= pane.bottom + 1]).toEqual([[`Changes: ${path}`], true, true]);
  });

  it("leaves a closed folder and a folded group closed, and scrolls to a row of another repository only once its files are listed", async () => {
    const view: GitViewFixture = await render(() => [GitFileRows.changed("docs/c.md"), GitFileRows.changed("src/a.ts")]);
    const shown: WritableSignal<GitDiffTarget | null> = tab();
    view.folderRow("docs").click();
    await view.fixture.whenStable();

    shown.set(targetOf("docs/c.md"));
    await view.fixture.whenStable();
    const closed: readonly unknown[] = [marked(view), view.folderRow("docs").getAttribute("aria-expanded")];
    view.find("nol-section-header button").click();
    shown.set(targetOf("src/a.ts"));
    await view.fixture.whenStable();
    const folded: readonly unknown[] = [marked(view), view.all(".segments").length];
    view.find("nol-section-header button").click();
    shown.set(targetOf("src/a.ts", false, "/other"));
    await view.fixture.whenStable();
    const elsewhere: readonly string[] = marked(view);
    view.folder.set("/other");
    await view.untilAsync(() => marked(view).length > 0);

    expect([closed, folded, elsewhere, marked(view)]).toEqual([[[], "false"], [[], 0], [], ["Changes: src/a.ts"]]);
  });

  it.each(AppearanceFixture.modes)("looks as the kit's current tree row, at rest, clicked and under the pointer, in %s mode", async mode => {
    onTestFailed(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const counts: LineCounts = new LineCounts(12, 3);
    const view: GitViewFixture = await render(() => [GitFixtures.entry("docs/c.md", FileState.Modified, FileState.Modified, counts),
      ...["src/a.ts", "src/b.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified, counts))]);
    view.context.allow("openDocument");
    view.element.style.width = "20rem";
    await view.leavePointerAsync();
    tab().set(targetOf("src/a.ts"));
    await view.fixture.whenStable();
    const row: HTMLElement = view.find(".file.current");
    const fill: string = RowOutline.colorOf("var(--nol-selected)", view.element);

    const fills: string[] = [getComputedStyle(row).backgroundColor];
    await page.screenshot({ element: view.find(".body"), path: `${screenshots}/git-file-group-current-${mode}.png` });
    await PointerFixture.hoverAsync(row);
    fills.push(getComputedStyle(row).backgroundColor);
    const actions: boolean = GitFileRows.actionsShownOf(row);
    await userEvent.click(view.fileName("src/a.ts"));
    await view.leavePointerAsync();
    fills.push(getComputedStyle(row).backgroundColor);

    expect([fills, actions, view.all(".file.current").length]).toEqual([[fill, fill, fill], true, 1]);
  });

  it("fills with Highlight, its text and counts in HighlightText, in forced colours", async () => {
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
    });
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    const view: GitViewFixture = await render(() => [GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified, new LineCounts(12, 3))]);
    tab().set(targetOf("src/a.ts"));
    await view.fixture.whenStable();
    const row: HTMLElement = view.find(".file.current");
    const text: string = RowOutline.colorOf("HighlightText", view.element);

    expect(getComputedStyle(row).backgroundColor).toBe(RowOutline.colorOf("Highlight", view.element));
    expect([".path", ".added", ".removed", ".state"].map(t => getComputedStyle(GitFileRows.partOf(row, t)).color)).toEqual([text, text, text, text]);
  });
});
