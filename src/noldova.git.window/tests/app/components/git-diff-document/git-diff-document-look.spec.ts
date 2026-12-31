/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type DebugElement, ErrorHandler } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { TextEdit, TextRange } from "@noldova/code.editor";
import { DiffEditorComponent } from "@noldova/code.editor.diff.angular";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitCode, GitFileTexts, LineEndChange } from "@noldova/git.protocol";
import type {} from "@vitest/browser-playwright";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const original: string = "export function total(items: readonly number[]): number {\n  let sum = 0;\n  for (const item of items)\n    sum += item;\n  return sum;\n}\n";
  const modified: string = "export function total(items: readonly number[]): number {\n  return items.reduce((sum, item) => sum + item, 0);\n}\n\nexport const none: number = total([]);\n";

  async function renderAsync(staged: boolean, changed: boolean = false, states: readonly [FileState, FileState] = [FileState.Unmodified, FileState.Modified],
    texts: GitFileTexts = new GitFileTexts("src/app/total.ts", original, modified, false, false), width: string = "56rem", failure: FailureCode = FailureCode.Stale): Promise<HTMLElement> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry(texts.path, states[0], states[1])]).toJson(),
      "git.fileTexts": texts.toJson(), "git.saveFile": GitFixtures.failure(failure)
    });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
    fixture.componentRef.setInput("instance", new GitDiffTarget(GitFixtures.folder, texts.path, staged).toInstance());
    const element: HTMLElement = fixture.nativeElement;
    element.style.display = "flex";
    element.style.width = width;
    element.style.height = "20rem";
    document.body.append(element);
    fixture.autoDetectChanges();
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-pane").length > 0 && !Object.isNull(element.querySelector(".count")));
    if (changed) {
      vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
      const editor: DebugElement = fixture.debugElement.query(By.directive(DiffEditorComponent));
      await Wait.until(() => !Object.isNull(fixture.debugElement.injector.get(GitViewStateService).status()));
      editor.injector.get(DiffEditorComponent).diff().modified.apply(new List([new TextEdit(TextRange.of(0, 0, 0, 0), "const x = 1;\n")]));
      await Wait.until(() => !Object.isNull(element.querySelector(".changed")));
    }
    await fixture.whenStable();
    return element;
  }

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
      document.body.querySelectorAll("nol-git-diff-document").forEach(t => t.remove());
    }
  });

  it.each(AppearanceFixture.modes)("heads the diff with one toolbar row, the file's path from the repository's top as a borderless address bar at "
    + "the start, folders then the current file, the count and buttons in order at the end, and fills the rest with the diff, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    const head: DOMRect = Geometry.box(element.querySelector(".head"));
    const bar: DOMRect = Geometry.box(element.querySelector(".path"));
    const field: HTMLElement | null = element.querySelector<HTMLElement>(".nol-address-bar-field");
    const crumbs: readonly Element[] = [...element.querySelectorAll(".nol-address-bar-crumbs :is(.nol-address-bar-segment, .nol-address-bar-chevron)")];
    const boxes: readonly DOMRect[] = crumbs.map(t => Geometry.box(t));
    const count: DOMRect = Geometry.box(element.querySelector(".count"));
    const buttons: readonly DOMRect[] = [".previous", ".next", ".wrap", ".stage-file", ".more"].map(t => Geometry.box(element.querySelector(t)));
    const diff: DOMRect = Geometry.box(element.querySelector(".diff"));
    const panes: readonly DOMRect[] = [...element.querySelectorAll(".nol-diff-editor-pane")].map(t => Geometry.box(t));
    const inOrder: boolean = buttons.every((t, i) => i === 0 ? t.left >= count.right : t.left >= (buttons[i - 1]?.right ?? 0));
    const crumbsInOrder: boolean = boxes.every((t, i) => i === 0 || t.left >= (boxes[i - 1]?.right ?? 0) - 0.5);
    const level: boolean = [...boxes, count, ...buttons].every(t => Math.abs((t.top + t.bottom) / 2 - (head.top + head.bottom) / 2) <= 1);
    const flat: boolean = Object.isNull(field) ? false : getComputedStyle(field).borderTopColor === "rgba(0, 0, 0, 0)"
      && getComputedStyle(field).backgroundColor === "rgba(0, 0, 0, 0)";

    expect([crumbs.map(t => t.classList.contains("nol-address-bar-chevron") ? "›" : t.querySelector(".nol-address-bar-segment-label")?.textContent?.trim()),
      crumbs.at(-1)?.getAttribute("aria-current"), crumbsInOrder, flat, element.querySelectorAll(".nol-address-bar-history").length])
      .toEqual([["src", "›", "app", "›", "total.ts"], "location", true, true, 0]);
    expect([Geometry.rem(head.height), Geometry.rem(bar.left - head.left), bar.right <= count.left, inOrder, level,
      Geometry.rem(head.right - (buttons.at(-1)?.right ?? 0)) <= 0.75, Geometry.rem(diff.top - head.bottom), Geometry.rem(element.getBoundingClientRect().bottom - diff.bottom)])
      .toEqual([2, 0.75, true, true, true, true, 0, 0]);
    expect([panes.length, Geometry.rem((panes[0]?.left ?? 0) - diff.left), Geometry.rem(diff.right - (panes[1]?.right ?? 0)), Geometry.rem((panes[1]?.left ?? 0) - (panes[0]?.right ?? 0)) <= 0.25])
      .toEqual([2, 0, 0, true]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("says under the toolbar that only the line endings changed, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, false, undefined,
      new GitFileTexts("src/app/total.ts", original, original.replaceAll("\n", "\r\n"), false, false, undefined, LineEndChange.ToCrLf));
    await page.screenshot({ element, path: `${screenshots}/git-diff-document-line-ends-${mode}.png` });
    const [head, note, diff, path]: readonly DOMRect[] = [".head", ".format", ".diff", ".path"].map(t => Geometry.box(element.querySelector(t)));

    expect(element.querySelector(".format")?.textContent).toBe("Only the line endings changed, from LF to CRLF.");
    const insetOf = (selector: string): number => parseFloat(getComputedStyle(element.querySelector(selector) ?? element).paddingLeft);
    expect([Geometry.rem((note?.top ?? 0) - (head?.bottom ?? 1)), Geometry.rem((diff?.top ?? 0) - (note?.bottom ?? 1)), Geometry.rem((note?.width ?? 0) - (head?.width ?? 1))]).toEqual([0, 0, 0]);
    expect(Geometry.rem((note?.left ?? 0) + insetOf(".format"))).toBe(Geometry.rem(path?.left ?? 0));
  });

  it.each(AppearanceFixture.modes)("paints no background but the changed lines' own, so the view's color shows behind the diff, solid or see-through, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    const colorsOf = (selector: string): readonly string[] => [...element.querySelectorAll(selector)].map(t => getComputedStyle(t).backgroundColor);
    const clear: string = "rgba(0, 0, 0, 0)";
    const areas: readonly string[] = [".head", ".stage", ".diff", ".nol-diff-editor-header", ".nol-diff-editor-pane", ".nol-code-editor-line-number:not(.nol-code-editor-row-spacer)"];

    expect(areas.map(t => [t, [...new Set(colorsOf(t))]])).toEqual(areas.map(t => [t, [clear]]));
    expect(getComputedStyle(element).backgroundColor).toBe(clear);
    expect(new Set(colorsOf(".nol-code-editor-row > .nol-code-editor-paint")).size).toBe(2);
    expect(colorsOf(".nol-code-editor-row > .nol-code-editor-paint")).not.toContain(clear);
  });

  it.each(AppearanceFixture.modes)("draws the path's folders muted and the file's name in the strong text color, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    const colorOf = (token: string): string => {
      const probe: HTMLElement = document.body.appendChild(document.createElement("div"));
      probe.style.color = `var(${token})`;
      const color: string = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const colors: readonly string[] = [...element.querySelectorAll<HTMLElement>(".nol-address-bar-crumbs .nol-address-bar-segment")]
      .map(t => getComputedStyle(t).color);
    const muted: string = colorOf("--nol-text-muted");
    const strong: string = colorOf("--nol-text-strong");

    expect([colors, muted !== strong]).toEqual([[muted, muted, strong], true]);
  });

  it.each(AppearanceFixture.modes)("folds a long path's first folders into More, keeping the current file's name whole and the folders nearest it, "
    + "in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const path: string = "src/noldova.ui.components.angular/src/app/components/navigation/tab-strip/tab/tab.component.css";
    const texts: GitFileTexts = new GitFileTexts(path, original, modified, false, false);
    const element: HTMLElement = await renderAsync(false, false, [FileState.Unmodified, FileState.Modified], texts, "36rem");
    await Wait.until(() => !Object.isNull(element.querySelector(".nol-address-bar-more")));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const labels: readonly HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".nol-address-bar-crumbs .nol-address-bar-segment-label")];
    const current: HTMLElement | undefined = labels.at(-1);
    const more: DOMRect = Geometry.box(element.querySelector(".nol-address-bar-more"));
    const first: DOMRect = Geometry.box(element.querySelector(".nol-address-bar-crumbs .nol-address-bar-segment"));

    expect([current?.textContent?.trim(), (current?.scrollWidth ?? 0) <= (current?.clientWidth ?? 0), labels.length < path.split("/").length,
      labels.map(t => t.textContent?.trim()).slice(-2), more.right <= first.left,
      Geometry.box(element.querySelector(".path")).right <= Geometry.box(element.querySelector(".count") ?? element.querySelector(".previous")).left])
      .toEqual(["tab.component.css", true, true, ["tab", "tab.component.css"], true, true]);

    await page.screenshot({ element: element.querySelector<HTMLElement>(".head") ?? element, path: `${screenshots}/git-diff-document-long-path-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows a file's name wider than the kit's 16rem segment whole when the header has room for it, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const path: string = "src/app/a-file-whose-name-runs-on-well-past-the-kits-sixteen-rem-segment-width.component.spec.ts";
    const element: HTMLElement = await renderAsync(false, false, [FileState.Unmodified, FileState.Modified],
      new GitFileTexts(path, original, modified, false, false), "72rem");
    const labels = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>(".nol-address-bar-crumbs .nol-address-bar-segment-label")];
    await Wait.until(() => labels().length === 3);
    const current: HTMLElement | undefined = labels().at(-1);

    expect([current?.textContent?.trim(), Geometry.rem(current?.getBoundingClientRect().width ?? 0) > 16,
      (current?.scrollWidth ?? 0) <= (current?.clientWidth ?? 0), element.querySelectorAll(".nol-address-bar-more").length])
      .toEqual([path.split("/").at(-1), true, true, 0]);
  });

  it.each(AppearanceFixture.modes)("puts each change's Stage and Revert buttons in the working tree's action strip at its gutter's start, on the change's first row, shown for the current change, with headers naming both sides, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    await Wait.until(() => element.querySelectorAll(".nol-code-editor-strip-action").length === 4);
    element.querySelector<HTMLElement>(".next")?.click();
    await Wait.until(() => element.querySelector(".count")?.textContent === "Change 1 of 2" && !Object.isNull(element.querySelector(".nol-code-editor-strip-current")));
    const panes: readonly Element[] = [...element.querySelectorAll(".nol-diff-editor-pane")];
    const strip: Element | null = panes[1]?.querySelector(".nol-code-editor-strip-action")?.closest(".nol-code-editor-strip") ?? null;
    const box: DOMRect = Geometry.box(strip);
    const gutter: DOMRect = Geometry.box(panes[1]?.querySelector(".nol-code-editor-gutter") ?? null);
    const buttons: readonly DOMRect[] = [...strip?.querySelectorAll(".nol-code-editor-strip-action") ?? []].map(t => Geometry.box(t));
    const row: DOMRect = Geometry.box([...panes[1]?.querySelectorAll(".nol-code-editor-line-number") ?? []]
      .find(t => t.querySelector(".nol-code-editor-number")?.textContent === "2") ?? null);
    const inside: boolean = buttons.every(t => t.left >= box.left && t.right <= box.right && t.top >= box.top && t.bottom <= box.bottom);

    expect([panes.map(t => t.querySelectorAll(".nol-code-editor-strip-action").length), element.querySelectorAll(".nol-code-editor-bar").length, Geometry.rem(box.left - gutter.left),
      Geometry.rem(box.top - row.top), inside, (buttons[1]?.left ?? 0) >= (buttons[0]?.right ?? 0), [...strip?.querySelectorAll(".nol-code-editor-strip-action") ?? []].map(t => getComputedStyle(t).opacity)])
      .toEqual([[0, 4], 0, 0, 0, true, true, ["1", "1"]]);
    expect([...element.querySelectorAll(".nol-diff-editor-header")].map(t => [...t.children].map(u => u.textContent).join(" "))).toEqual(["Staged −4", "Working tree +3 editable"]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-actions-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("stands each line beside its counterpart while Wrap lines is on, after a line that wraps higher on one side and after one only the other side has, in %s mode", async mode => {
    localStorage.removeItem("git.diffWrapsLines");
    onTestFinished(() => localStorage.removeItem("git.diffWrapsLines"));
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const long: string = "a line long enough to take several rows in a pane of this width, whatever the font ";
    const texts: GitFileTexts = new GitFileTexts("notes.md", `# Notes\nold ${long}\nsame\n${long}\nend\n`, `# Notes\nnew ${long}${long}\nsame\nadded ${long}\n${long}\nend\n`, false, false);
    const element: HTMLElement = await renderAsync(false, false, [FileState.Unmodified, FileState.Modified], texts);
    const rows = (pane: number): readonly DOMRect[] => [...element.querySelectorAll(".nol-diff-editor-pane")[pane]?.querySelectorAll(".nol-code-editor-line") ?? []].map(t => Geometry.box(t));
    const plain: number = rows(0).length;
    element.querySelector<HTMLElement>(".wrap")?.click();
    await Wait.until(() => rows(0).length > plain && rows(0).length === rows(1).length);
    const panes: readonly Element[] = [...element.querySelectorAll(".nol-diff-editor-pane")];
    const numbers: readonly Element[] = [...panes[0]?.querySelectorAll(".nol-code-editor-line-number") ?? []];
    const topOf = (line: number): number => Geometry.box(numbers.find(t => t.querySelector(".nol-code-editor-number")?.textContent.trim() === String(line)) ?? null).top;
    const textAt = (pane: number, top: number): string | undefined => [...panes[pane]?.querySelectorAll(".nol-code-editor-line") ?? []].find(t => Geometry.rem(Geometry.box(t).top - top) === 0)?.textContent.slice(0, 11);

    expect([1, 2, 3, 4, 5].map(t => [textAt(0, topOf(t)), textAt(1, topOf(t))]))
      .toEqual([["# Notes", "# Notes"], ["old a line ", "new a line "], ["same", "same"], ["a line long", "a line long"], ["end", "end"]]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-wrapped-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows the staged side read-only under the HEAD and Staged headers, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(true);
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-header").length === 2 && element.querySelector(".nol-diff-editor-header-added")?.textContent === "+3");

    expect([...element.querySelectorAll(".nol-diff-editor-header")].map(t => [...t.children].map(u => u.textContent).join(" "))).toEqual(["HEAD −4", "Staged +3"]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-staged-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("says the file changed on disk in a band under the head, its Reload button at the end, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, true);
    const band: DOMRect = Geometry.box(element.querySelector(".changed"));
    const text: DOMRect = Geometry.box(element.querySelector(".changed-text"));
    const reload: DOMRect = Geometry.box(element.querySelector(".reload"));

    expect([Geometry.rem(band.top - Geometry.box(element.querySelector(".head")).bottom), Geometry.rem(text.left - band.left), Geometry.rem(band.right - reload.right), Geometry.rem(Geometry.box(element.querySelector(".diff")).top - band.bottom)])
      .toEqual([0, 0.75, 0.75, 0]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-changed-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("keeps Try again beside the save failure under the head, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, true, undefined, undefined, "30rem", FailureCode.Refused);
    const band: DOMRect = Geometry.box(element.querySelector(".changed"));
    const text: DOMRect = Geometry.box(element.querySelector(".save-failure"));
    const retry: DOMRect = Geometry.box(element.querySelector(".retry"));

    expect([Geometry.rem(band.top - Geometry.box(element.querySelector(".head")).bottom), Geometry.rem(text.left - band.left), Geometry.rem(band.right - retry.right), Geometry.rem(Geometry.box(element.querySelector(".diff")).top - band.bottom)])
      .toEqual([0, 0.75, 0.75, 0]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-unsaved-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows an untracked file in one pane that fills the diff, one number column of its own lines, every line added, with its change's actions and one header naming the working tree with its added count only, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, false, [FileState.Untracked, FileState.Untracked], new GitFileTexts("src/app/total.ts", "", modified, false, false));
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-pane").length === 1 && element.querySelectorAll(".nol-code-editor-strip-action").length === 2);
    const diff: DOMRect = Geometry.box(element.querySelector(".diff"));
    const pane: DOMRect = Geometry.box(element.querySelector(".nol-diff-editor-pane"));

    expect([Geometry.rem(pane.left - diff.left), Geometry.rem(diff.right - pane.right), headerOf(element), numbersOf(element), Geometry.rem(numberEdge(element))])
      .toEqual([0, 0, [["Working tree", "+5", "editable"]], ["1", "2", "3", "4", "5", "6"], 0]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-untracked-${mode}.png` });
  });

  it("numbers an untracked file with no newline at its end by its own lines only, with its added count only", async () => {
    const element: HTMLElement = await renderAsync(false, false, [FileState.Untracked, FileState.Untracked], new GitFileTexts("src/app/total.ts", "", modified.slice(0, -1), false, false));
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-pane").length === 1 && numbersOf(element).length === 5);

    expect([headerOf(element), numbersOf(element), Geometry.rem(numberEdge(element))]).toEqual([[["Working tree", "+5", "editable"]], ["1", "2", "3", "4", "5"], 0]);
  });

  it.each(AppearanceFixture.modes)("shows a file deleted from the working tree in one pane that fills the diff, one number column of its own lines, every line removed, under one header naming the staged side with its removed count only, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, false, [FileState.Unmodified, FileState.Deleted], new GitFileTexts("src/app/total.ts", original, "", false, true));
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-pane").length === 1 && numbersOf(element).length === 7);
    const diff: DOMRect = Geometry.box(element.querySelector(".diff"));
    const pane: DOMRect = Geometry.box(element.querySelector(".nol-diff-editor-pane"));

    expect([Geometry.rem(pane.left - diff.left), Geometry.rem(diff.right - pane.right), headerOf(element), numbersOf(element), Geometry.rem(numberEdge(element))])
      .toEqual([0, 0, [["Staged", "−6"]], ["1", "2", "3", "4", "5", "6", "7"], 0]);
  });

  function headerOf(element: HTMLElement): readonly (readonly string[])[] {
    return [...element.querySelectorAll(".nol-diff-editor-header")].map(t => [...t.querySelectorAll("span")].map(part => part.textContent));
  }

  function numbersOf(element: HTMLElement): readonly string[] {
    return [...element.querySelectorAll(".nol-code-editor-line-number")].map(t => [...t.querySelectorAll(".nol-code-editor-number")].map(n => n.textContent).join("|"));
  }

  function numberEdge(element: HTMLElement): number {
    const rights: readonly number[] = [...element.querySelectorAll(".nol-code-editor-number")].map(t => t.getBoundingClientRect().right);

    return Math.max(...rights) - Math.min(...rights);
  }

  it.each(AppearanceFixture.modes)("starts the offer to load a file's missing text where its path starts, right under the toolbar, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.fileTexts": GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing)
    });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
    fixture.componentRef.setInput("instance", new GitDiffTarget(GitFixtures.folder, "src/a.ts", false).toInstance());
    const element: HTMLElement = fixture.nativeElement;
    element.style.display = "flex";
    element.style.width = "56rem";
    element.style.height = "20rem";
    document.body.append(element);
    fixture.autoDetectChanges();
    await Wait.until(() => !Object.isNull(element.querySelector("nol-git-content-missing")));
    await fixture.whenStable();
    const head: DOMRect = Geometry.box(element.querySelector(".head"));
    const offer: DOMRect = Geometry.box(element.querySelector("nol-git-content-missing"));
    const text: DOMRect = Geometry.box(element.querySelector("nol-git-content-missing .text"));
    const button: DOMRect = Geometry.box(element.querySelector("nol-git-content-missing button"));
    await page.screenshot({ element, path: `${screenshots}/git-diff-document-content-missing-${mode}.png` });

    expect([Geometry.rem(offer.top - head.bottom), Geometry.rem(text.left - head.left), Geometry.rem(head.right - button.right), Geometry.rem(button.top - offer.top)])
      .toEqual([0, 0.75, 0.75, 0.5]);
  });
});
