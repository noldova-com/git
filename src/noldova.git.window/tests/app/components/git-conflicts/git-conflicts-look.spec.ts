/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { ConflictKind, FileState, GitConflict, GitMarkerCheck, GitOperation, OperationKind } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { GitConflictsComponent } from "../../../../src/app/components/git-conflicts/git-conflicts.component.ts";
import { GitResolvedBy } from "../../../../src/app/enums/git-resolved-by.ts";
import { GitResolving } from "../../../../src/app/services/git-resolving.ts";
import { ConflictLook } from "../../../fixtures/conflict-look.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitLayout } from "../../../fixtures/git-layout.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitConflictsComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("rounds its cards as the kit's large cards, draws a clean file's icon in the icon colour, takes a side with a toolbar button, marks abort and commit with icons,"
    + " ends the files card's counts 0.75rem inside it, and fills a side's box with its scroller, which scrolls a long line sideways, with its text 0.75rem in and 0.25rem down, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching,
        "git.status": GitFixtures.status([
          GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.DeletedByThem),
          GitFixtures.entry("src/b.ts", FileState.Modified, FileState.Unmodified), GitFixtures.entry("src/c.ts", FileState.Modified, FileState.Unmodified)
        ], null, { operation: new GitOperation(OperationKind.Merge, "feature", "Merge branch 'feature'"), fingerprint: "f1" }).toJson(),
        "git.conflict": new GitConflict("src/a.ts", ConflictKind.DeletedByThem, OperationKind.Merge, "b\n", `ours\n${"const ours = 0; ".repeat(8)}\n`, null, null, "main", "feature", null, null,
          false, false).toJson()
      });
      GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
      onTestFinished(() => GitResolving.opened.set(new Map()));
      GitResolving.open(GitFixtures.folder, "src/a.ts");
      const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
      fixture.componentRef.setInput("instance", GitFixtures.folder);
      fixture.autoDetectChanges();
      const element: HTMLElement = fixture.nativeElement;
      element.style.width = "60rem";
      element.style.height = "30rem";
      await Wait.until(() => !Object.isNull(element.querySelector(".take-ours")));
      await fixture.whenStable();

      expect([".operation", ".files", ".pane.ours", ".pane.theirs"].map(t => Geometry.rem(parseFloat(getComputedStyle(ConflictLook.find(element, t)).borderTopLeftRadius))))
        .toEqual([0.5, 0.5, 0.5, 0.5]);
      expect([getComputedStyle(ConflictLook.find(element, ".file.clean .file-icon")).color, getComputedStyle(ConflictLook.find(element, ".file.conflicted .file-icon")).color])
        .toEqual([ConflictLook.color("var(--nol-icon-color)"), ConflictLook.color("var(--nol-warning)")]);
      expect(RightEdge.missesOf(ConflictLook.find(element, ".files"), RightEdge.insideOf(ConflictLook.find(element, ".files"), 0.75), [".group:first-child .count", ".group:not(:first-child) .count"])).toEqual([]);

      expect([ConflictLook.iconMarks(ConflictLook.find(element, ".abort")), ConflictLook.iconMarks(ConflictLook.find(element, ".continue"))]).toEqual([["close", 1, true], ["check", 1, true]]);

      expect(RowLook.of(element.querySelectorAll(".file.clean"))).toEqual(RowLook.kit);
      const files: HTMLElement = ConflictLook.find(element, ".files");
      expect(Geometry.rem(Geometry.box(ConflictLook.find(element, ".file.selected")).left - Geometry.box(files).left - files.clientLeft))
        .toBe(Geometry.rem(AppearanceFixture.measureLook("content-padding-inline")) - 0.5);

      const head: HTMLElement = ConflictLook.find(element, ".ours .pane-head");
      const take: DOMRect = Geometry.box(ConflictLook.find(element, ".take-ours"));
      const headBox: DOMRect = Geometry.box(head);
      const label: DOMRect = Geometry.box(ConflictLook.find(element, ".take-ours .nol-toolbar-button-label"));
      expect([Geometry.rem(take.height), Geometry.rem(headBox.right - label.right), Geometry.rem(label.left - take.left)]).toEqual([1.5, 0.75, 0.375]);
      expect(Geometry.rem(take.top - headBox.top)).toBe(Geometry.rem(headBox.bottom - head.clientTop - parseFloat(getComputedStyle(head).borderBottomWidth) - take.bottom));

      await Wait.until(() => !Object.isNull(element.querySelector(".ours .code .nol-code-editor-line")));
      const code: DOMRect = Geometry.box(ConflictLook.find(element, ".ours .code"));
      const view: HTMLElement = ConflictLook.find(element, ".ours .code .nol-code-editor-scroller");
      const scroller: DOMRect = Geometry.box(view);
      const line: DOMRect = Geometry.box(ConflictLook.find(element, ".ours .code .nol-code-editor-line"));
      expect([Geometry.rem(scroller.left - code.left), Geometry.rem(code.right - scroller.right), Geometry.rem(scroller.top - code.top), Geometry.rem(code.bottom - scroller.bottom),
        view.scrollWidth > view.clientWidth, Geometry.rem(code.height) > 4, Geometry.rem(line.left - code.left), Geometry.rem(line.top - code.top)])
        .toEqual([0, 0, 0, 0, true, true, 0.75, 0.25]);

      await page.screenshot({ element, path: `${screenshots}/git-conflicts-${mode}.png` });
    });

  it.each(AppearanceFixture.modes)("shows a cherry-pick with nothing left to commit whole, its text wrapped beside Abort and Skip, which stand with the icon on its first line, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching, "git.markerCheck": new GitMarkerCheck([]).toJson(), "git.status": GitFixtures.status([], null,
          { operation: new GitOperation(OperationKind.CherryPick, "ab".repeat(20), "Read the notes once"), fingerprint: "f1" }).toJson()
      });
      GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
      onTestFinished(() => GitResolving.resolutions.set(new Map()));
      GitResolving.record(GitFixtures.folder, "src/notes.ts", GitResolvedBy.Ours);
      const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
      fixture.componentRef.setInput("instance", GitFixtures.folder);
      fixture.autoDetectChanges();
      const element: HTMLElement = fixture.nativeElement;
      element.style.width = "60rem";
      element.style.height = "20rem";
      await Wait.until(() => !Object.isNull(element.querySelector(".skip")));
      await fixture.whenStable();

      const text: HTMLElement = ConflictLook.find(element, ".operation-text");
      const line: DOMRect | undefined = ConflictLook.find(element, ".operation-text .strong").getClientRects()[0];
      const middle = (box: DOMRect | undefined): number => Geometry.rem(((box?.top ?? 0) + (box?.bottom ?? 0)) / 2);
      const misses: readonly number[] = [".operation-icon", ".abort", ".skip"].map(t => Math.abs(middle(Geometry.box(ConflictLook.find(element, t))) - middle(line)));
      await page.screenshot({ element, path: `${screenshots}/git-conflicts-emptied-${mode}.png` });

      expect(misses.filter(t => t > 0.0625)).toEqual([]);
      expect([text.scrollWidth <= text.clientWidth, ConflictLook.iconMarks(ConflictLook.find(element, ".skip"))]).toEqual([true, ["skip_next", 1, true]]);
      expect([...element.querySelectorAll(".operation button")].map(t => t.classList.contains("nol-button-secondary"))).toEqual([true, false]);
      expect(GitLayout.problemsOf(element)).toEqual([]);
    });

  it("gives each half of the gap between two conflicted files to the file beside it, so no click between them is lost", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(["src/a.ts", "src/b.ts", "src/c.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Unmodified, null, ConflictKind.DeletedByThem)), null,
        { operation: new GitOperation(OperationKind.Merge, "feature", "Merge branch 'feature'"), fingerprint: "f1" }).toJson(),
      "git.conflict": new GitConflict("src/a.ts", ConflictKind.DeletedByThem, OperationKind.Merge, "b\n", "ours\n", null, null, "main", "feature", null, null, false, false).toJson()
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    onTestFinished(() => GitResolving.opened.set(new Map()));
    GitResolving.open(GitFixtures.folder, "src/a.ts");
    const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "60rem";
    element.style.height = "30rem";
    await Wait.until(() => element.querySelectorAll(".file.conflicted").length === 3);
    await fixture.whenStable();

    expect([RowLook.of(element.querySelectorAll(".file.conflicted")), RowLook.lostClicksOf(element.querySelectorAll(".file.conflicted"))]).toEqual([RowLook.kit, 0]);
  });

  it.each(AppearanceFixture.modes)("lays the merge editor's Ours and Theirs side by side over the result as the frame's cards, a quarter rem apart, each under its 2rem head, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const merged: string = "<<<<<<< main\nours 1\n=======\ntheirs 1\n>>>>>>> feature\nkept\n<<<<<<< main\nours 2\n=======\ntheirs 2\n>>>>>>> feature\n";
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching,
        "git.status": GitFixtures.status([
          GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)
        ], null, { operation: new GitOperation(OperationKind.Merge, "feature", "Merge branch 'feature'"), fingerprint: "f1" }).toJson(),
        "git.conflict": new GitConflict("src/a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", merged, "main", "feature", null, null, false, false).toJson(),
        "git.markerCheck": new GitMarkerCheck([]).toJson()
      });
      GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
      onTestFinished(() => GitResolving.opened.set(new Map()));
      GitResolving.open(GitFixtures.folder, "src/a.ts");
      const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
      fixture.componentRef.setInput("instance", GitFixtures.folder);
      fixture.autoDetectChanges();
      const element: HTMLElement = fixture.nativeElement;
      element.style.width = "80rem";
      element.style.height = "40rem";
      await Wait.until(() => !Object.isNull(element.querySelector(".nol-merge-editor-output .pane-head")));
      await fixture.whenStable();

      const cards: readonly HTMLElement[] = [".nol-merge-editor-side:first-child", ".nol-merge-editor-side:last-child", ".nol-merge-editor-output"].map(t => ConflictLook.find(element, t));
      const ours: DOMRect = Geometry.box(ConflictLook.find(element, ".nol-merge-editor-side:first-child"));
      const theirs: DOMRect = Geometry.box(ConflictLook.find(element, ".nol-merge-editor-side:last-child"));
      const result: DOMRect = Geometry.box(ConflictLook.find(element, ".nol-merge-editor-output"));
      expect([Geometry.rem(theirs.left - ours.right), Geometry.rem(result.top - ours.bottom), Geometry.rem(result.top - theirs.bottom), Geometry.rem(result.left - ours.left), Geometry.rem(result.right - theirs.right)])
        .toEqual([0.25, 0.25, 0.25, 0, 0]);
      expect(cards.map(card => [Geometry.rem(parseFloat(getComputedStyle(card).borderTopLeftRadius)), getComputedStyle(card).backgroundColor]))
        .toEqual(cards.map(() => [0.5, ConflictLook.color("var(--nol-panel)")]));

      const heads: readonly (readonly number[])[] = cards.map(card => {
        const head: HTMLElement = card.querySelector<HTMLElement>(":scope > .pane-head") ?? card;
        const last: DOMRect = Geometry.box(head.lastElementChild?.querySelector(".nol-toolbar-button-label") ?? head.lastElementChild);
        return [Geometry.rem(Geometry.box(head).top - Geometry.box(card).top - card.clientTop), Geometry.rem(Geometry.box(head).height), Geometry.rem(Geometry.box(head).right - last.right), Geometry.rem(Geometry.box(head.firstElementChild).left - Geometry.box(head).left)];
      });
      expect(heads).toEqual([[0, 2, 0.75, 0.75], [0, 2, 0.75, 0.75], [0, 2, 0.75, 0.75]]);
      expect([getComputedStyle(ConflictLook.find(element, ".pane-head.ours .bar")).backgroundColor, getComputedStyle(ConflictLook.find(element, ".pane-head.theirs .bar")).backgroundColor])
        .toEqual([ConflictLook.color("var(--nol-author-3)"), ConflictLook.color("var(--nol-author-5)")]);
      const next: DOMRect = Geometry.box(ConflictLook.find(element, ".next"));
      const label: DOMRect = Geometry.box(ConflictLook.find(element, ".next .nol-toolbar-button-label"));
      expect([Geometry.rem(next.height), label.width > 0, element.querySelector(".nol-merge-editor-bar")]).toEqual([1.5, true, null]);

      ConflictLook.find(element, ".show-base").click();
      await Wait.until(() => !Object.isNull(element.querySelector(".nol-merge-editor-base > .pane-head")));
      await fixture.whenStable();
      const columns: readonly DOMRect[] = [...element.querySelectorAll(".nol-merge-editor-side")].map(t => Geometry.box(t));
      const baseCard: HTMLElement = ConflictLook.find(element, ".nol-merge-editor-base");
      const baseHead: DOMRect = Geometry.box(ConflictLook.find(element, ".nol-merge-editor-base > .pane-head"));
      expect(columns.slice(1).map((t, i) => Geometry.rem(t.left - (columns[i]?.right ?? 0)))).toEqual([0.25, 0.25]);
      expect([Geometry.rem(baseHead.top - Geometry.box(baseCard).top - baseCard.clientTop), Geometry.rem(baseHead.height), Geometry.rem(Geometry.box(ConflictLook.find(element, ".nol-merge-editor-base > .pane-head .pane-icon")).left - baseHead.left)])
        .toEqual([0, 2, 0.75]);
      expect(getComputedStyle(ConflictLook.find(element, ".show-base")).backgroundColor).toBe(ConflictLook.color("var(--nol-toolbar-hover)"));

      await page.screenshot({ element, path: `${screenshots}/git-conflicts-base-${mode}.png` });

      await page.screenshot({ element, path: `${screenshots}/git-conflicts-merge-${mode}.png` });
      await KitIcon.expectNeutralAsync(element, ".pane-icon");
    });

  it.each(AppearanceFixture.modes)("shows the note of a file taken from disk whole above the merge editor, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const [start, end]: readonly string[] = ["export class Greeting {\n  // Says hello in the morning and in the evening.\n", "\n  public readonly isPolite = true;\n}\n"];
    const [ours, theirs]: readonly string[] = ["  public readonly text = \"Good morning\";", "  public readonly text = \"Good evening\";"];
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/greeting.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
        GitFixtures.entry("src/farewell.ts", FileState.Modified, FileState.Unmodified)], null,
      { operation: new GitOperation(OperationKind.Merge, "evening", "Merge branch 'evening'"), fingerprint: "f1" }).toJson(),
      "git.conflict": new GitConflict("src/greeting.ts", ConflictKind.BothModified, OperationKind.Merge, "", `${start}${ours}${end}`, `${start}${theirs}${end}`,
        `${start}<<<<<<< main\n${ours}\n=======\n${theirs}\n>>>>>>> evening${end}`, "main", "evening", null, null, false, false, undefined, true).toJson(),
      "git.markerCheck": new GitMarkerCheck([]).toJson()
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "80rem";
    element.style.height = "40rem";
    await Wait.until(() => element.querySelectorAll(".nol-merge-editor-pane .nol-code-editor-action").length > 0);
    await fixture.whenStable();
    await page.screenshot({ element, path: `${screenshots}/git-conflicts-note-${mode}.png` });

    const note: HTMLElement = ConflictLook.find(element, ".note-line");
    expect([note.textContent, note.scrollWidth <= note.clientWidth, Geometry.box(note).bottom <= Geometry.box(element.querySelector(".merge")).top]).toEqual([
      "This file is shown as it is now on disk. Take all ours and Take all theirs replace all of it, including any changes you made.", true, true]);
    expect(GitLayout.problemsOf(element)).toEqual([]);
  });

  it.each(AppearanceFixture.modes)("fits the app's narrowest window, 640 by 480 less the title bar and margins, with nothing clipped, outside it or overlapping, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const merged: string = "<<<<<<< main\nours 1\n=======\ntheirs 1\n>>>>>>> feature\nkept\n";
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([
        GitFixtures.entry("src/app/app-adapter.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
        GitFixtures.entry("src/b.ts", FileState.Modified, FileState.Unmodified)
      ], null, { operation: new GitOperation(OperationKind.Merge, "feature", "Merge branch 'feature'"), fingerprint: "f1" }).toJson(),
      "git.conflict": new GitConflict("src/app/app-adapter.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", merged, "main", "feature",
        null, null, false, false).toJson(),
      "git.markerCheck": new GitMarkerCheck([]).toJson()
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    onTestFinished(() => GitResolving.opened.set(new Map()));
    GitResolving.open(GitFixtures.folder, "src/app/app-adapter.ts");
    const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "39.5rem";
    element.style.height = "27rem";
    await Wait.until(() => !Object.isNull(element.querySelector(".nol-merge-editor-output .pane-head")));
    await fixture.whenStable();

    await page.screenshot({ element, path: `${screenshots}/git-conflicts-narrow-${mode}.png` });
    expect(GitLayout.problemsOf(element).filter(t => !t.startsWith("scrolls sideways: div.nol-code-editor-scroller "))).toEqual([]);
  });

  it.each(AppearanceFixture.modes)("keeps the banner's buttons whole under its text and each side's short commit id after its cut branch name in a 30rem middle, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const merged: string = "<<<<<<< main\nours 1\n=======\ntheirs 1\n>>>>>>> fix/rename-detection\nkept\n";
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching,
        "git.status": GitFixtures.status([GitFixtures.entry("src/app/app-adapter.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)], null,
          { operation: new GitOperation(OperationKind.Merge, "fix/rename-detection", "Merge branch 'fix/rename-detection'"), fingerprint: "f1" }).toJson(),
        "git.conflict": new GitConflict("src/app/app-adapter.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", merged, "main",
          "fix/rename-detection", "3b9f001".padEnd(40, "0"), "e07a3c2".padEnd(40, "0"), false, false).toJson(),
        "git.markerCheck": new GitMarkerCheck([]).toJson()
      });
      GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
      onTestFinished(() => GitResolving.opened.set(new Map()));
      GitResolving.open(GitFixtures.folder, "src/app/app-adapter.ts");
      const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
      fixture.componentRef.setInput("instance", GitFixtures.folder);
      fixture.autoDetectChanges();
      const element: HTMLElement = fixture.nativeElement;
      element.style.width = "30rem";
      element.style.height = "40rem";
      await Wait.until(() => !Object.isNull(element.querySelector(".nol-merge-editor-output .pane-head")));
      await fixture.whenStable();
      const banner: DOMRect = Geometry.box(element.querySelector(".operation"));
      const text: DOMRect = Geometry.box(element.querySelector(".operation-text"));

      await page.screenshot({ element, path: `${screenshots}/git-conflicts-30rem-${mode}.png` });
      expect([ConflictLook.wholeIn(element, ".operation .abort", banner), ConflictLook.wholeIn(element, ".operation .continue", banner)]).toEqual([[true, true], [true, true]]);
      expect(RightEdge.missesOf(element, RightEdge.endOf(element.querySelector(".operation .continue") ?? element), [".pane-head.theirs .take-theirs"])).toEqual([]);
      expect(Geometry.box(element.querySelector(".operation .abort")).top).toBeGreaterThanOrEqual(text.bottom);
      expect([ConflictLook.commitOf(element, "ours"), ConflictLook.commitOf(element, "theirs")]).toEqual([["· 3b9f001", true], ["· e07a3c2", true]]);
      expect(GitLayout.problemsOf(element).filter(t => !t.startsWith("scrolls sideways: div.nol-code-editor-scroller "))).toEqual([]);
      const heads: readonly HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".pane-head")];
      expect(heads.flatMap(head => [...head.querySelectorAll<HTMLElement>("button")].map(button => {
        const label: HTMLElement | null = button.querySelector<HTMLElement>(".nol-toolbar-button-label, .nol-button-label");
        return [button.className.split(" ")[0], (label?.scrollWidth ?? 0) <= (label?.clientWidth ?? 0), Geometry.box(button).left >= Geometry.box(head).left && Geometry.box(button).right <= Geometry.box(head).right];
      }))).toEqual(heads.flatMap(head => [...head.querySelectorAll<HTMLElement>("button")].map(button => [button.className.split(" ")[0], true, true])));
    });
});
