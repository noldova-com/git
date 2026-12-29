/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { DiffScope, DiffScopeKind } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";

import { GitContentMissingComponent } from "../../../../src/app/components/git-content-missing/git-content-missing.component.ts";
import { GitMissingContent } from "../../../../src/app/models/git-missing-content.ts";
import { Resources } from "../../../../src/resources.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitContentMissingComponent", () => {
  class Piece {
    public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
    public readonly held: GitHeldRequests = new GitHeldRequests(this.context, ["git.loadDiff"]);
    public readonly fixture: ComponentFixture<GitContentMissingComponent>;
    public loads: number = 0;

    public constructor() {
      TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }] });
      this.fixture = TestBed.createComponent(GitContentMissingComponent);
      this.fixture.componentInstance.loaded.subscribe(() => this.loads++);
      this.show("a.ts");
      document.body.append(this.element);
      this.fixture.autoDetectChanges();
    }

    public get element(): HTMLElement {
      return this.fixture.nativeElement;
    }

    public get button(): HTMLButtonElement {
      const found: HTMLButtonElement | null = this.element.querySelector("button");
      if (Object.isNull(found))
        throw new Error("No button.");
      return found;
    }

    public shown(): readonly unknown[] {
      return [this.element.querySelector(".text")?.textContent, this.element.querySelector("[role=alert]")?.textContent ?? null, this.button.textContent, this.button.disabled];
    }

    // Whether each load asked for so far was cancelled.
    public get cancelled(): readonly unknown[] {
      return this.context.callsOf("requestAsync").map(t => t[2] instanceof AbortSignal && t[2].aborted);
    }

    public show(path: string): void {
      this.fixture.componentRef.setInput("content", new GitMissingContent(GitFixtures.folder, new DiffScope(DiffScopeKind.Staged), path, "old.ts"));
    }
  }

  const atRest: readonly unknown[] = [Resources.contentMissing, null, "Load it", false];

  it("says the content isn't here and asks for nothing until its button is pressed, then loads that diff once and says it is loaded", async () => {
    const piece: Piece = new Piece();
    await piece.fixture.whenStable();
    const before: readonly unknown[] = [piece.shown(), piece.context.callsOf("requestAsync")];

    piece.button.click();
    await piece.fixture.whenStable();
    const loading: readonly unknown[] = [piece.shown(), piece.loads];
    piece.button.click();
    await piece.held.answerAsync("git.loadDiff", null);
    await Wait.until(() => piece.loads > 0);

    expect(before).toEqual([atRest, []]);
    expect(loading).toEqual([[Resources.contentMissing, null, "Loading…", true], 0]);
    expect([piece.loads, piece.context.callsOf("requestAsync").map(t => t.slice(0, 2)), piece.cancelled]).toEqual([1, [
      ["git.loadDiff", { folder: GitFixtures.folder, scope: { kind: "Staged" }, path: "a.ts", originalPath: "old.ts" }]
    ], [false]]);
  });

  it("says why a load failed as an alert, and loads again from the same button", async () => {
    const piece: Piece = new Piece();

    piece.button.click();
    await piece.held.answerAsync("git.loadDiff", GitFixtures.lost("The host can't be reached."));
    await Wait.until(() => !Object.isNull(piece.element.querySelector("[role=alert]")));
    const failed: readonly unknown[] = [piece.shown(), piece.loads];
    piece.button.click();
    await piece.fixture.whenStable();
    const again: readonly unknown[] = piece.shown();
    await piece.held.answerAsync("git.loadDiff", null);
    await Wait.until(() => piece.loads > 0);

    expect(failed).toEqual([["The host can't be reached.", "The host can't be reached.", "Load it", false], 0]);
    expect([again, piece.loads]).toEqual([[Resources.contentMissing, null, "Loading…", true], 1]);
  });

  it.each([[null, true], ["The host can't be reached.", false]] as const)("keeps its load, and what came of it, when the view that shows it reads the same diff again (failure: %s)", async (failure, isLoaded) => {
    const piece: Piece = new Piece();

    piece.button.click();
    await piece.fixture.whenStable();
    piece.show("a.ts");
    await piece.fixture.whenStable();
    const during: readonly unknown[] = [piece.shown(), piece.cancelled];
    await piece.held.answerAsync("git.loadDiff", Object.isNull(failure) ? null : GitFixtures.lost(failure));
    await Wait.until(() => !piece.button.disabled);
    piece.show("a.ts");
    await piece.fixture.whenStable();

    expect(during).toEqual([[Resources.contentMissing, null, "Loading…", true], [false]]);
    expect([piece.loads, piece.shown()]).toEqual([isLoaded ? 1 : 0, isLoaded ? atRest : [failure, failure, "Load it", false]]);
  });

  it("starts afresh for another diff, cancels the load of the one before and leaves out its answer, and loads the new one", async () => {
    const piece: Piece = new Piece();

    piece.button.click();
    await piece.fixture.whenStable();
    piece.show("b.ts");
    await piece.fixture.whenStable();
    const next: readonly unknown[] = [piece.shown(), piece.cancelled];
    await piece.held.answerAsync("git.loadDiff", GitFixtures.lost("Cancelled."));
    await Wait.drainedAsync();
    const after: readonly unknown[] = [piece.shown(), piece.loads];
    piece.button.click();
    await piece.held.answerAsync("git.loadDiff", null);
    await Wait.until(() => piece.loads > 0);

    expect([next, after, piece.cancelled]).toEqual([[atRest, [true]], [atRest, 0], [true, false]]);
  });

  it.each([[null], [GitFixtures.lost("Cancelled.")]])("cancels its load once it is gone, and says nothing (answer: %s)", async answer => {
    const piece: Piece = new Piece();
    const reported = vi.spyOn(TestBed.inject(ErrorHandler), "handleError");

    piece.button.click();
    await piece.fixture.whenStable();
    piece.fixture.destroy();
    const cancelled: readonly unknown[] = piece.cancelled;
    await piece.held.answerAsync("git.loadDiff", answer);
    await Wait.drainedAsync();

    expect([cancelled, piece.loads, reported.mock.calls]).toEqual([[true], 0, []]);
  });

  it("passes an error that isn't the window's failure to the error handler, and offers the load again", async () => {
    const piece: Piece = new Piece();
    const bug: TypeError = new TypeError("Not a function.");
    const reported: Promise<unknown> = new Promise(resolve => vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(resolve));

    piece.button.click();
    await piece.held.answerAsync("git.loadDiff", bug);

    expect(await reported).toBe(bug);
    await Wait.until(() => !piece.button.disabled);
    expect([piece.shown(), piece.loads]).toEqual([atRest, 0]);
  });

  it.each(AppearanceFixture.modes)(
    "keeps its button beside the text in a wide view and under it in a narrow one, both whole, in %s mode", async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      onTestFinished(() => AppearanceFixture.reset());
      const piece: Piece = new Piece();
      onTestFinished(() => piece.element.remove());
      const placesAt = (width: string): readonly unknown[] => {
        piece.element.style.width = width;
        const host: DOMRect = Geometry.box(piece.element);
        const text: DOMRect = Geometry.box(piece.element.querySelector(".text"));
        const button: DOMRect = Geometry.box(piece.button);
        const isLevel: boolean = Math.abs((text.top + text.bottom) / 2 - (button.top + button.bottom) / 2) <= 1;
        return [Geometry.rem(text.left - host.left), isLevel ? Geometry.rem(button.left - text.right) : null, isLevel ? Geometry.rem(host.right - button.right) : Geometry.rem(button.left - host.left),
          isLevel ? 0 : Geometry.rem(button.top - text.bottom), piece.element.scrollWidth <= piece.element.clientWidth];
      };
      await piece.fixture.whenStable();

      expect(placesAt("40rem")).toEqual([0, 0.75, 0, 0, true]);
      await page.screenshot({ element: piece.element, path: `../../../../../../_build/window/screenshots/git-content-missing-${mode}.png` });
      expect(placesAt("14rem")).toEqual([0, null, 0, 0.5, true]);
    });
});
