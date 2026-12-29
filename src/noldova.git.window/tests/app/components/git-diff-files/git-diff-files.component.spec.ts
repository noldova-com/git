/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { DiffFile, DiffHunk, DiffLine, DiffScope, DiffScopeKind, DiffTotals, FailureCode, FileChange, GitCode, GitDiff, GitDiffParams, LineKind } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { GitDiffFilesComponent } from "../../../../src/app/components/git-diff-files/git-diff-files.component.ts";
import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { DeepRows } from "../../../fixtures/deep-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

class OpenedFiles {
  public readonly fixture: ComponentFixture<GitDiffFilesComponent>;
  public readonly answers: (() => Promise<JsonValue>)[];

  public constructor(fixture: ComponentFixture<GitDiffFilesComponent>, answers: (() => Promise<JsonValue>)[]) {
    this.fixture = fixture;
    this.answers = answers;
  }
}

describe("GitDiffFilesComponent outside the Git view", () => {
  it("reads the scope's diff from the repository and lists its files as a tree, with no layout button to switch", async () => {
    const context = new FakeWindowPartContext();
    const scope = new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40));
    context.answer("requestAsync", async () => new GitDiff([...GitFixtures.diff("src/app/a.ts", new FixtureLine(LineKind.Added, "one")).files,
      ...GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Added, "two")).files], 0, 0, false).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", scope);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await new Promise<void>(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!Object.isNull(element.querySelector(".file-row"))) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(element, { childList: true, subtree: true });
    });

    expect(context.callsOf("requestAsync")).toEqual([["git.diff", new GitDiffParams(GitFixtures.folder, scope).toJson()]]);
    expect([...element.querySelectorAll(".file-row")].map(t => [t.classList.contains("folder"), t.getAttribute("title")])).toEqual([[true, "src"], [true, "src/app"], [false, "src/app/a.ts"], [false, "src/b.ts"]]);
    expect(element.querySelector("nol-git-file-layout-button")).toBeNull();
    await KitIcon.expectNeutralAsync(element, ".file-row.folder .ms");
  });

  it("offers to load contents a partial clone left out in place of the files, and reads the diff again once they are loaded", async () => {
    const context = new FakeWindowPartContext();
    const scope = new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40));
    let isLoaded: boolean = false;
    GitFixtures.answerWith(context, {
      "git.diff": () => isLoaded ? GitFixtures.diff("a.ts", new FixtureLine(LineKind.Added, "one")).toJson() : GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing),
      "git.loadDiff": () => {
        isLoaded = true;
        return null;
      }
    });
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", scope);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await Wait.until(() => !Object.isNull(element.querySelector("nol-git-content-missing")));
    const offered: readonly unknown[] = [element.querySelector(".note.error"), element.querySelectorAll(".file-row").length];

    element.querySelector<HTMLElement>("nol-git-content-missing button")?.click();
    await Wait.until(() => !Object.isNull(element.querySelector(".file-row")));

    const params: JsonValue = new GitDiffParams(GitFixtures.folder, scope).toJson();
    expect([offered, element.querySelector("nol-git-content-missing")]).toEqual([[null, 0], null]);
    expect(context.callsOf("requestAsync").map(t => t.slice(0, 2))).toEqual([["git.diff", params], ["git.loadDiff", params], ["git.diff", params]]);
  });

  it("keeps a load that runs when the same diff is read again, and drops its offer once that read has the contents", async () => {
    const context = new FakeWindowPartContext();
    const held = new GitHeldRequests(context, ["git.diff", "git.loadDiff"]);
    const scope = (): DiffScope => new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40));
    const missing = (): Error => GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", scope());
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const button = (): HTMLButtonElement | null => element.querySelector<HTMLButtonElement>("nol-git-content-missing button");
    await held.answerAsync("git.diff", missing());
    await Wait.until(() => !Object.isNull(button()));

    button()?.click();
    await Wait.until(() => button()?.disabled === true);
    fixture.componentRef.setInput("scope", scope());
    await fixture.whenStable();
    const during: unknown = button()?.disabled;
    await held.answerAsync("git.diff", missing());
    await Wait.drainedAsync();
    const after: unknown = button()?.disabled;
    fixture.componentRef.setInput("scope", scope());
    await held.answerAsync("git.diff", GitFixtures.diff("a.ts", new FixtureLine(LineKind.Added, "one")).toJson());
    await Wait.until(() => !Object.isNull(element.querySelector(".file-row")));

    expect([during, after, button()]).toEqual([true, true, null]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.loadDiff").map(t => t[2] instanceof AbortSignal && t[2].aborted)).toEqual([true]);
  });

  it("draws its folder and file rows with the kit's row height, gap and corners, no click lost between them, and as high as a host sets that height", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => AppearanceFixture.reset());
    const context = new FakeWindowPartContext();
    context.answer("requestAsync", async () => GitFixtures.diff("src/a.ts", new FixtureLine(LineKind.Added, "one")).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await Wait.until(() => element.querySelectorAll(".file-row").length === 2);
    const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const heights = (): readonly number[] => [...element.querySelectorAll(".file-row")].map(t => t.getBoundingClientRect().height / rem);
    const look: readonly unknown[] = [RowLook.of(element.querySelectorAll(".file-row")), RowLook.lostClicksOf(element.querySelectorAll(".file-row"))];
    const kit: readonly number[] = heights();
    const under: readonly number[] = RowLook.underHeadersOf(element);

    element.style.setProperty("--nol-row-height", "2rem");

    expect([look, kit, under, heights()]).toEqual([[RowLook.kit, 0], [1.5, 1.5], [0.125], [2, 2]]);
  });

  it("keeps a deep file's counts and letter in its row at the narrowest dock, and indents it by its whole depth in a wide page", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    onTestFinished(() => AppearanceFixture.reset());
    const context = new FakeWindowPartContext();
    const lines: readonly FixtureLine[] = Array.from({ length: 2468 }, (_, i) => new FixtureLine(i % 2 === 0 ? LineKind.Added : LineKind.Removed, "x"));
    context.answer("requestAsync", async () => new GitDiff(DeepRows.paths.flatMap(t => GitFixtures.diff(t, ...lines).files), 0, 0, false).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    // As the pane that holds it: the host itself has no box.
    element.style.cssText = "display: block; width: 40rem; padding-inline: 0.5rem; box-sizing: border-box; font: var(--nol-text-panel) var(--nol-font-sans)";
    await Wait.until(() => element.querySelectorAll(".file-row:not(.folder)").length === DeepRows.paths.length);
    const rows: readonly HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".file-row:not(.folder)")];
    const cut = (): readonly string[] => rows.flatMap(t => DeepRows.cutOf(t, ".added, .removed, .letter"));
    const wide: readonly unknown[] = [DeepRows.startsOf(rows).map(t => t / AppearanceFixture.toPixels(1)), cut()];
    element.style.width = "var(--nol-dock-min-size)";

    expect([wide, cut()]).toEqual([[[8, 6.5, 5, 3.5, 2], []], []]);
  });

  it("starts a file's open diff where its row does, by its whole depth where the row fits with it, and no further in than its row where it "
    + "doesn't", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    onTestFinished(() => AppearanceFixture.reset());
    const context = new FakeWindowPartContext();
    const long: readonly FixtureLine[] = Array.from({ length: 240 }, (_, i) => new FixtureLine(i % 2 === 0 ? LineKind.Added : LineKind.Removed, "x"));
    context.answer("requestAsync", async () => new GitDiff([
      ...DeepRows.paths.flatMap((t, i) => GitFixtures.diff(t, ...long.slice(0, i === DeepRows.paths.length - 1 ? long.length : 2)).files),
      ...GitFixtures.diff("b.ts", ...long.slice(0, 1)).files
    ], 0, 0, false).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.cssText = "display: block; width: 40rem; padding-inline: 0.5rem; box-sizing: border-box; font: var(--nol-text-panel) var(--nol-font-sans)";
    await Wait.until(() => element.querySelectorAll(".file-row:not(.folder)").length === 6);
    for (const row of element.querySelectorAll<HTMLElement>(".file-row:not(.folder)"))
      row.click();
    await Wait.until(() => element.querySelectorAll(".diff").length === 6);
    const startsOf = (selector: string): readonly number[] => [...element.querySelectorAll(selector)]
      .map(t => (t.getBoundingClientRect().left - element.getBoundingClientRect().left) / AppearanceFixture.toPixels(1) - 0.5);
    const apart = (): readonly boolean[] => startsOf(".diff").map((t, i) => Math.abs(t - (startsOf("nol-file-badge")[i] ?? Number.NaN)) > 0.01);
    const wide: readonly unknown[] = [startsOf(".diff"), apart()];
    element.style.width = "var(--nol-dock-min-size)";
    const narrow: readonly number[] = startsOf(".diff");

    expect(wide).toEqual([[7.5, 6, 4.5, 3, 1.5, 0], Array.from({ length: 6 }, () => false)]);
    expect([(narrow[0] ?? Number.NaN) < 4.5, narrow.slice(4), apart()]).toEqual([true, [1.5, 0], Array.from({ length: 6 }, () => false)]);
  });

  it("follows a layout it is given, such as a pull request page's own, with the layout button that sets it", async () => {
    const context = new FakeWindowPartContext();
    const layout: WritableSignal<GitFileLayout> = signal(GitFileLayout.List);
    context.answer("requestAsync", async () => GitFixtures.diff("src/a.ts", new FixtureLine(LineKind.Added, "one")).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.componentRef.setInput("layout", layout);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await Wait.until(() => !Object.isNull(element.querySelector(".file-row")));
    const listed = [...element.querySelectorAll(".file-row")].map(t => t.getAttribute("title"));
    layout.set(GitFileLayout.Folders);
    await fixture.whenStable();

    expect([listed, [...element.querySelectorAll(".file-row")].map(t => t.getAttribute("title")), !Object.isNull(element.querySelector("nol-git-file-layout-button"))])
      .toEqual([["src/a.ts"], ["src", "src/a.ts"], true]);
  });

  it("heads a diff its budget cut with the whole diff's files and lines, and one it read whole with its own files'", async () => {
    const context = new FakeWindowPartContext();
    const shown: GitDiff = GitFixtures.diff("src/a.ts", new FixtureLine(LineKind.Added, "one"), new FixtureLine(LineKind.Removed, "two"));
    const diffs: GitDiff[] = [new GitDiff(shown.files, shown.totalBytes, 2389, true, new DiffTotals(2391, 14214, 13074)), shown];
    context.answer("requestAsync", async () => diffs.shift()?.toJson() ?? null);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const header = (): string[] => [...element.querySelectorAll("nol-section-header [role=heading], nol-section-header .totals > span")].map(t => t.textContent.trim());
    await Wait.until(() => !Object.isNull(element.querySelector(".file-row")));
    const cut: string[] = header();
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "1".repeat(40), "9".repeat(40)));
    await Wait.until(() => diffs.length === 0 && !Object.isNull(element.querySelector(".file-row")));

    expect([cut, header()]).toEqual([["2391 files changed", "+14214", "−13074"], ["1 file changed", "+1", "−1"]]);
  });

  it("says a renamed file came from its old file name, its row's title holding the whole old path", async () => {
    const context = new FakeWindowPartContext();
    const renamed = new DiffFile("src/log-fixture.ts", undefined, "tests/old/log.fixture.ts", undefined, FileChange.Renamed, null, null, false, null, [], false);
    context.answer("requestAsync", async () => new GitDiff([renamed], 0, 0, false).toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture = TestBed.createComponent(GitDiffFilesComponent);
    fixture.componentRef.setInput("folder", GitFixtures.folder);
    fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await Wait.until(() => !Object.isNull(element.querySelector(".file-row:not(.folder)")));
    const row: Element | null = element.querySelector(".file-row:not(.folder)");

    expect([row?.querySelector(".grow")?.textContent, row?.getAttribute("title")])
      .toEqual(["log-fixture.ts from log.fixture.ts", "src/log-fixture.ts from tests/old/log.fixture.ts"]);
  });

  describe("revealing a line", () => {
    const twoHunks: GitDiff = new GitDiff([new DiffFile("src/app.ts", undefined, "src/app.ts", undefined, FileChange.Modified, null, null, false, null, [
      new DiffHunk(3, 2, 3, 1, "", [new DiffLine(LineKind.Context, 3, 3, "one"), new DiffLine(LineKind.Removed, 4, null, "gone")]),
      new DiffHunk(19, 2, 20, 3, "", [new DiffLine(LineKind.Context, 19, 20, "two"), new DiffLine(LineKind.Added, null, 21, "three"),
        new DiffLine(LineKind.Context, 20, 22, "four")])
    ], false)], 0, 0, false);

    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function openAsync(): Promise<OpenedFiles> {
      const context = new FakeWindowPartContext();
      const answers: (() => Promise<JsonValue>)[] = [async () => twoHunks.toJson(), async () => twoHunks.toJson()];
      context.answer("requestAsync", async () => answers.shift()?.() ?? null);
      TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
      const fixture = TestBed.createComponent(GitDiffFilesComponent);
      fixture.componentRef.setInput("folder", GitFixtures.folder);
      fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "0".repeat(40), "9".repeat(40)));
      fixture.autoDetectChanges();
      await Wait.until(() => fixture.componentInstance.isRead());
      return new OpenedFiles(fixture, answers);
    }

    it("marks the line as the diff leaves it, counting each hunk's header and skipping removed lines, and scrolls it into view", async () => {
      const { fixture } = await openAsync();
      const scrolled: HTMLElement[] = [];
      vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
        scrolled.push(this);
      });
      const element: HTMLElement = fixture.nativeElement;
      const holds = [fixture.componentInstance.holds("src/app.ts"), fixture.componentInstance.holds("src/new.ts")];

      fixture.componentInstance.reveal("src/app.ts", 21);
      await Wait.until(() => scrolled.length > 0);
      const first = [element.querySelector(".marked-line")?.textContent, scrolled.map(t => t.classList.contains("marked-line"))];
      fixture.componentInstance.reveal("src/app.ts", 3);
      await Wait.until(() => scrolled.length > 1);

      expect([holds, first]).toEqual([[true, false], ["+three", [true]]]);
      expect([...element.querySelectorAll(".marked-line")].map(t => t.textContent)).toEqual([" one"]);
    });

    it("scrolls to the file's row and marks nothing for a line no hunk shows, a removed line's old number among them, and drops the mark on a new read", async () => {
      const { fixture, answers } = await openAsync();
      const scrolled: HTMLElement[] = [];
      vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
        scrolled.push(this);
      });
      const element: HTMLElement = fixture.nativeElement;
      fixture.componentInstance.reveal("src/app.ts", 4);
      await Wait.until(() => scrolled.length > 0);
      const missed = [element.querySelector(".marked-line"), scrolled.map(t => t.getAttribute("title"))];
      fixture.componentInstance.reveal("src/app.ts", 22);
      await Wait.until(() => scrolled.length > 1);
      const marked: boolean = !Object.isNull(element.querySelector(".marked-line"));

      fixture.componentRef.setInput("scope", new DiffScope(DiffScopeKind.Range, "1".repeat(40), "9".repeat(40)));
      await Wait.until(() => answers.length === 0 && fixture.componentInstance.isRead());

      expect([missed, marked, element.querySelector(".marked-line"), element.querySelector(".file-row.open")]).toEqual([[null, ["src/app.ts"]], true, null, null]);
    });
  });
});
