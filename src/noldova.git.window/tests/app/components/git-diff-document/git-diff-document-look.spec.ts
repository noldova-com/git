/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type DebugElement } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { TextEdit, TextRange } from "@noldova/code.editor";
import { DiffEditorComponent } from "@noldova/code.editor.diff.angular";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitFileTexts } from "@noldova/git.protocol";
import type {} from "@vitest/browser-playwright";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const rem = (pixels: number): number => Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  const box = (element: Element | null): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
  const original: string = "export function total(items: readonly number[]): number {\n  let sum = 0;\n  for (const item of items)\n    sum += item;\n  return sum;\n}\n";
  const modified: string = "export function total(items: readonly number[]): number {\n  return items.reduce((sum, item) => sum + item, 0);\n}\n\nexport const none: number = total([]);\n";

  async function renderAsync(staged: boolean, changed: boolean = false): Promise<HTMLElement> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("src/app/total.ts", FileState.Unmodified, FileState.Modified)]).toJson(), "git.fileTexts": new GitFileTexts("src/app/total.ts", original, modified, false).toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Stale)
    });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
    fixture.componentRef.setInput("instance", new GitDiffTarget(GitFixtures.folder, "src/app/total.ts", staged).toInstance());
    const element: HTMLElement = fixture.nativeElement;
    element.style.display = "flex";
    element.style.width = "56rem";
    element.style.height = "20rem";
    document.body.append(element);
    fixture.autoDetectChanges();
    await Wait.until(() => element.querySelectorAll(".nol-diff-editor-pane").length === 2);
    if (changed) {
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

  it.each(AppearanceFixture.modes)("heads the two sides with the file and its sides, the change buttons at the end, and fills the rest with the diff, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    const head: DOMRect = box(element.querySelector(".head"));
    const path: DOMRect = box(element.querySelector(".path"));
    const next: DOMRect = box(element.querySelector(".next"));
    const diff: DOMRect = box(element.querySelector(".diff"));
    const panes: readonly DOMRect[] = [...element.querySelectorAll(".nol-diff-editor-pane")].map(t => box(t));

    expect([rem(head.height), rem(path.left - head.left), rem(head.right - next.right) <= 0.75, rem(diff.top - head.bottom), rem(element.getBoundingClientRect().bottom - diff.bottom)])
      .toEqual([2, 0.75, true, 0, 0]);
    expect([panes.length, rem((panes[0]?.left ?? 0) - diff.left), rem(diff.right - (panes[1]?.right ?? 0)), rem((panes[1]?.left ?? 0) - (panes[0]?.right ?? 0)) <= 0.25])
      .toEqual([2, 0, 0, true]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("draws each change's bar on the working tree's side, its note at the start and its actions at the end, beside a blank row on the other side, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false);
    await Wait.until(() => element.querySelectorAll(".nol-code-editor-bar").length === 2);
    const panes: readonly Element[] = [...element.querySelectorAll(".nol-diff-editor-pane")];
    const first: Element | null = panes[1]?.querySelector(".nol-code-editor-bar") ?? null;
    const bar: DOMRect = box(first);
    const note: DOMRect = box(first?.querySelector(".nol-code-editor-bar-note") ?? null);
    const actions: readonly DOMRect[] = [...first?.querySelectorAll(".nol-code-editor-action") ?? []].map(t => box(t));
    const spacers: readonly DOMRect[] = [...panes[0]?.querySelectorAll(".nol-code-editor-row-spacer") ?? []].map(t => box(t));

    expect(panes.map(t => t.querySelectorAll(".nol-code-editor-bar").length)).toEqual([0, 2]);
    expect([rem(note.left - bar.left), rem(bar.right - (actions[1]?.right ?? 0)), (actions[0]?.left ?? 0) >= note.right, (actions[1]?.left ?? 0) >= (actions[0]?.right ?? 0)])
      .toEqual([0.75, 0.75, true, true]);
    expect(spacers.some(t => rem(t.top - bar.top) === 0)).toBe(true);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-bars-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows the staged side read-only under HEAD and the index, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(true);

    expect(element.querySelector(".sides")?.textContent).toBe("HEAD ↔ Index");

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-staged-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("says the file changed on disk in a band under the head, its Reload button at the end, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await renderAsync(false, true);
    const band: DOMRect = box(element.querySelector(".changed"));
    const text: DOMRect = box(element.querySelector(".changed-text"));
    const reload: DOMRect = box(element.querySelector(".reload"));

    expect([rem(band.top - box(element.querySelector(".head")).bottom), rem(text.left - band.left), rem(band.right - reload.right), rem(box(element.querySelector(".diff")).top - band.bottom)])
      .toEqual([0, 0.75, 0.75, 0]);

    await page.screenshot({ element, path: `${screenshots}/git-diff-document-changed-${mode}.png` });
  });
});
