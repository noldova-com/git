/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ApplicationRef, ErrorHandler } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { CoreConditions } from "@noldova/code.editor";
import { DiffSide } from "@noldova/code.editor.diff";
import { DiffEditorComponent } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";
import { FileNotOpenedException, FileNotShownException } from "@noldova/desktop.window";
import { FailureCode, FileState, GitFileTexts, type JsonValue } from "@noldova/git.protocol";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffScreen } from "../../../fixtures/git-diff-screen.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRunner } from "../../../fixtures/git-held-runner.fixture.ts";
import { OtherWindow } from "../../../fixtures/other-window.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent toolbar", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);

  it("moves to the next and the previous change from its buttons, disabled until the diff shows", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, false, ["git.fileTexts"]);
    await Wait.until(() => screen.element.querySelectorAll(".actions button").length === 5);
    const before: readonly boolean[] = [screen.find<HTMLButtonElement>(".previous").disabled, screen.find<HTMLButtonElement>(".next").disabled];
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    const editor: DiffEditorComponent | null = screen.editor();
    const moves: string[] = [];
    if (!Object.isNull(editor)) {
      vi.spyOn(editor, "nextChange").mockImplementation(() => {
        moves.push("next");
        return true;
      });
      vi.spyOn(editor, "previousChange").mockImplementation(() => {
        moves.push("previous");
        return true;
      });
    }
    screen.find(".next").click();
    screen.find(".previous").click();

    expect([before, moves]).toEqual([[true, true], ["next", "previous"]]);
  });

  it("counts the changes of a view drawn again with a missing side while the first view's comparison was still running", async () => {
    const runner: GitHeldRunner = new GitHeldRunner();
    TestBed.configureTestingModule({ providers: [{ provide: GitDiffDocumentComponent.diffRunner, useValue: runner }] });
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\n", "two\n", false, false);
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": () => texts.toJson(),
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, texts.missing ? FileState.Deleted : FileState.Modified)]).toJson() });
    await screen.untilEditorAsync();
    await screen.fixture.whenStable();
    const running: readonly string[] = screen.texts(".count");

    texts = new GitFileTexts("src/a.ts", "one\n", "", false, true);
    await screen.state.refreshAsync();
    await Wait.until(() => screen.editor()?.diff().missingSide === DiffSide.Modified);
    await Wait.until(() => screen.texts(".count").length === 1);
    runner.releaseAll();

    expect([running, screen.texts(".count")]).toEqual([[], ["1 change"]]);
  });

  it("shows no count while the first comparison runs, then counts the changes, and names the current one once the caret moves into it", async () => {
    const runner: GitHeldRunner = new GitHeldRunner();
    TestBed.configureTestingModule({ providers: [{ provide: GitDiffDocumentComponent.diffRunner, useValue: runner }] });
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    await screen.untilEditorAsync();
    await screen.fixture.whenStable();
    const running: readonly string[] = screen.texts(".count");
    runner.releaseAll();
    await Wait.until(() => screen.texts(".count").length === 1);
    const counted: readonly string[] = screen.texts(".count");
    screen.find(".next").click();
    await Wait.until(() => screen.texts(".count")[0] === "Change 1 of 1");

    expect(running).toEqual([]);
    expect(counted).toEqual(["1 change"]);
  });

  it("names each toolbar button in its tooltip, Previous change and Next change with their keys", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    await screen.untilEditorAsync();
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    const shown = (): string => document.querySelector("nol-tooltip")?.textContent?.trim() ?? "";
    const tips: string[] = [];
    for (const button of screen.element.querySelectorAll<HTMLElement>(".actions button")) {
      await PointerFixture.hoverAsync(button);
      await Wait.until(() => shown().startsWith(button.getAttribute("aria-label") ?? "-"));
      tips.push(shown());
    }
    const mac: boolean = CoreConditions.platform.defaultValue === "mac";

    expect(tips).toEqual([mac ? "Previous change (⌥ArrowUp)" : "Previous change (Alt+ArrowUp)", mac ? "Next change (⌥ArrowDown)" : "Next change (Alt+ArrowDown)",
      "Wrap lines", "Stage all changes in this file", "More actions"]);
  });

  it("leaves a block's deeper indent out of the diff until Show whitespace changes is on in More actions, and keeps the choice for the next diff", async () => {
    localStorage.removeItem("git.diffShowsWhitespace");
    onTestFinished(() => localStorage.removeItem("git.diffShowsWhitespace"));
    const deeper: GitFileTexts = new GitFileTexts("src/a.ts", "a\nb\nc\n", "  a\n  x\n  c\n", false, false);
    const item = (): HTMLElement | null => document.querySelector<HTMLElement>("button[nol-menu-item][data-action=whitespace]");
    const ranges = (screen: GitDiffScreen): readonly (readonly number[])[] => [...screen.editor()?.diff().changes ?? []].map(t => [t.originalStart, t.originalEnd]);
    const toggleAsync = async (screen: GitDiffScreen): Promise<string | null | undefined> => {
      screen.find(".more").click();
      await Wait.until(() => !Object.isNull(item()));
      const checked: string | null | undefined = item()?.getAttribute("aria-checked");
      item()?.click();
      await screen.fixture.whenStable();
      await screen.editor()?.diff().settledAsync();

      return checked;
    };
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": deeper.toJson() });
    await screen.untilEditorAsync();
    await screen.editor()?.diff().settledAsync();

    const hidden: readonly unknown[] = ranges(screen);
    const before: string | null | undefined = await toggleAsync(screen);
    const whole: readonly unknown[] = ranges(screen);
    screen.fixture.destroy();
    const next: GitDiffScreen = screen.openNext(false);
    await next.untilEditorAsync();
    await next.editor()?.diff().settledAsync();
    const kept: readonly unknown[] = ranges(next);
    const after: string | null | undefined = await toggleAsync(next);

    expect([hidden, before, whole]).toEqual([[[1, 2]], "false", [[0, 3]]]);
    expect([kept, after, ranges(next)]).toEqual([[[0, 3]], "true", [[1, 2]]]);
  });

  it("says that only whitespace changed in a file, and shows the change in every open diff once Show whitespace changes is on", async () => {
    localStorage.removeItem("git.diffShowsWhitespace");
    onTestFinished(() => localStorage.removeItem("git.diffShowsWhitespace"));
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "a\nb\n", "a\n  b\n", false, false).toJson() });
    const second: GitDiffScreen = screen.openNext(true);
    const seen = (): readonly unknown[] => [screen, second].map(t => [t.texts(".count"), t.texts(".nol-diff-editor-whitespace")]);
    await Promise.all([screen.untilEditorAsync(), second.untilEditorAsync()]);
    await Wait.until(() => [screen, second].every(t => t.texts(".nol-diff-editor-whitespace").length === 1));
    const hidden: readonly unknown[] = seen();
    screen.find(".more").click();
    await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=whitespace]")));
    document.querySelector<HTMLElement>("button[nol-menu-item][data-action=whitespace]")?.click();
    await Wait.until(() => [screen, second].every(t => t.texts(".count")[0] === "1 change"));

    const note: string = "Only whitespace at the start or end of lines changed.";
    expect([hidden, seen()]).toEqual([[[["0 changes"], [note]], [["0 changes"], [note]]], [[["1 change"], []], [["1 change"], []]]]);
  });

  it("shows whitespace changes in every open diff, and hides them again, when another window switches them", async () => {
    localStorage.removeItem("git.diffShowsWhitespace");
    onTestFinished(() => localStorage.removeItem("git.diffShowsWhitespace"));
    const other: OtherWindow = new OtherWindow();
    onTestFinished(() => other.close());
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "a\nb\n", "a\n  b\n", false, false).toJson() });
    const second: GitDiffScreen = screen.openNext(true);
    const showAsync = (count: string): Promise<void> => Wait.until(() => [screen, second].every(t => t.texts(".count")[0] === count));
    await Promise.all([screen.untilEditorAsync(), second.untilEditorAsync()]);

    await showAsync("0 changes");
    other.keep("git.diffShowsWhitespace", "[true]");
    await showAsync("1 change");
    other.keep("git.diffShowsWhitespace", "[false]");
    await showAsync("0 changes");

    expect([screen, second].map(t => t.texts(".count"))).toEqual([["0 changes"], ["0 changes"]]);
  });

  it("wraps the long lines of every open diff at a press of Wrap lines, also of one out of view then, whose pressed state and name follow, and unwraps them at the next", async () => {
    localStorage.removeItem("git.diffWrapsLines");
    onTestFinished(() => localStorage.removeItem("git.diffWrapsLines"));
    const long: string = "word ".repeat(400);
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", `a\n${long}\n`, `b\n${long}\n`, false, false).toJson() });
    const second: GitDiffScreen = screen.openNext(true);
    const rows = (t: GitDiffScreen): number => t.element.querySelectorAll(".nol-code-editor-line").length;
    const buttons = (): readonly unknown[] => [screen, second].map(t => [t.find(".wrap").getAttribute("aria-pressed"), t.find(".wrap").getAttribute("aria-label")]);
    await Promise.all([screen.untilEditorAsync(), second.untilEditorAsync()]);
    await Wait.until(() => rows(second) === 6);
    const off: readonly unknown[] = buttons();
    second.find(".wrap").click();
    await Wait.until(() => rows(second) > 6);
    onTestFinished(() => screen.element.remove());
    document.body.append(screen.element);
    await Wait.until(() => rows(screen) > 6);
    const on: readonly unknown[] = buttons();
    screen.find(".wrap").click();
    await Wait.until(() => [screen, second].every(t => rows(t) === 6));

    expect([off, on, buttons()]).toEqual([[["false", "Wrap lines"], ["false", "Wrap lines"]], [["true", "Don't wrap lines"], ["true", "Don't wrap lines"]],
      [["false", "Wrap lines"], ["false", "Wrap lines"]]]);
  });

  it("opens the file from More actions, and shows it in its folder when the system won't open its kind", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    const refusals: boolean[] = [false, true];
    screen.context.answer("openFileAsync", () => refusals.shift() === true ? Promise.reject(new FileNotOpenedException("Noldova", "A code file doesn't open.")) : Promise.resolve());
    screen.context.answer("showInFolderAsync", () => Promise.resolve());
    await screen.untilEditorAsync();
    const openAsync = async (count: number): Promise<void> => {
      screen.find(".more").click();
      await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=open]")));
      document.querySelector<HTMLElement>("button[nol-menu-item][data-action=open]")?.click();
      await Wait.until(() => screen.context.callsOf("openFileAsync").length === count);
      await Wait.drainedAsync();
    };

    await openAsync(1);
    const shownFirst: number = screen.context.callsOf("showInFolderAsync").length;
    await openAsync(2);

    expect([screen.context.callsOf("openFileAsync"), shownFirst, screen.context.callsOf("showInFolderAsync")])
      .toEqual([[[`${GitFixtures.folder}/src/a.ts`], [`${GitFixtures.folder}/src/a.ts`]], 0, [[`${GitFixtures.folder}/src/a.ts`]]]);
  });

  it("draws the file's path from the repository's top as an address bar the person can't type in, the file current, and shows a clicked segment "
    + "in the system's file manager, handing on its failure", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    const handled: unknown[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    const failures: (Error | null)[] = [null, new Error("The folder is gone.")];
    screen.context.answer("showInFolderAsync", () => {
      const failure: Error | null = failures.shift() ?? null;
      return Object.isNull(failure) ? Promise.resolve() : Promise.reject(failure);
    });
    await screen.untilEditorAsync();
    const segments: readonly HTMLElement[] = [...screen.element.querySelectorAll<HTMLElement>(".nol-address-bar-crumbs .nol-address-bar-segment")];
    segments[0]?.click();
    segments[1]?.click();
    await Wait.until(() => handled.length === 1);

    expect([screen.texts(".nol-address-bar-crumbs .nol-address-bar-segment-label"), segments.map(t => t.getAttribute("aria-current")),
      screen.element.querySelectorAll(".nol-address-bar-history, .nol-address-bar-browse, .nol-address-bar-input").length,
      screen.context.callsOf("showInFolderAsync"), handled.map(t => t instanceof Error ? t.message : t)])
      .toEqual([["src", "a.ts"], [null, "location"], 0, [[`${GitFixtures.folder}/src`], [`${GitFixtures.folder}/src/a.ts`]], ["The folder is gone."]]);
  });

  it("shows a deleted file's or folder's nearest folder the system shows, up to the repository's, and hands on a refusal of the repository's own "
    + "folder", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    const handled: unknown[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    const gone: Set<string> = new Set([`${GitFixtures.folder}/src/a.ts`]);
    screen.context.answer("showInFolderAsync", (path: string) => gone.has(path)
      ? Promise.reject(new FileNotShownException("Noldova", "no file can be read at the path.")) : Promise.resolve());
    await screen.untilEditorAsync();
    const file = (): HTMLElement => [...screen.element.querySelectorAll<HTMLElement>(".nol-address-bar-crumbs .nol-address-bar-segment")].at(-1)
      ?? screen.element;
    file().click();
    await Wait.until(() => screen.context.callsOf("showInFolderAsync").length === 2);
    const before: number = handled.length;
    gone.add(`${GitFixtures.folder}/src`).add(GitFixtures.folder);
    file().click();
    await Wait.until(() => handled.length === 1);

    expect([before, screen.context.callsOf("showInFolderAsync"), handled.map(t => t instanceof FileNotShownException ? t.reason : t)])
      .toEqual([0, [[`${GitFixtures.folder}/src/a.ts`], [`${GitFixtures.folder}/src`], [`${GitFixtures.folder}/src/a.ts`], [`${GitFixtures.folder}/src`],
        [GitFixtures.folder]], ["no file can be read at the path."]]);
  });

  it("lists under a folder's chevron, in the first redraw after the click, the changed folders and files under it that the status holds, folders first, "
    + "and shows a chosen one in the system's file manager", async () => {
    const entries = ["src/a.ts", "src/z.ts", "src/lib/b.ts", "src/lib/deep/c.ts", "docs/d.md", "srcs/e.ts", "src/"]
      .map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified));
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.status": GitFixtures.status(entries).toJson() });
    screen.context.answer("showInFolderAsync", () => Promise.resolve());
    await screen.untilEditorAsync();
    await Wait.until(() => (screen.state.status()?.entries.length ?? 0) === entries.length);
    screen.find(".nol-address-bar-crumbs .nol-address-bar-chevron").click();
    const rows = (): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")];
    const labels = (): readonly string[] => rows().map(t => t.querySelector(".nol-menu-item-label")?.textContent?.trim() ?? "");
    // The click itself draws the menu before any list can answer, so the list must be there in the redraw that comes before the next frame.
    await Promise.resolve();
    TestBed.inject(ApplicationRef).tick();
    const first: readonly string[] = labels();
    const checked: readonly (string | null)[] = rows().map(t => t.getAttribute("aria-checked"));
    rows()[0]?.click();
    await Wait.until(() => screen.context.callsOf("showInFolderAsync").length === 1);

    expect([first, checked, screen.context.callsOf("showInFolderAsync")])
      .toEqual([["lib", "a.ts", "z.ts"], ["false", "true", "false"], [[`${GitFixtures.folder}/src/lib`]]]);
  });

  const twoChanged: JsonValue = GitFixtures.status(["src/a.ts", "src/z.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified)))
    .toJson();
  it.each([
    ["every changed file", twoChanged, ["a.ts", "z.ts"]],
    ["only the open file", GitFixtures.failure(FailureCode.Refused), ["a.ts"]]
  ])("shows a folder's list opened before the status as loading, then lists %s once it has come or failed", async (_listed, answer, expected) => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, false, ["git.status"]);
    await screen.untilEditorAsync();
    screen.find(".nol-address-bar-crumbs .nol-address-bar-chevron").click();
    const isLoading = (): boolean => !Object.isNull(document.querySelector("button[nol-menu-item][aria-label=Loading]"));
    await Wait.until(isLoading);
    await Wait.drainedAsync();
    const whileComing: boolean = isLoading();
    await screen.held.answerAsync("git.status", answer);
    await Wait.until(() => !isLoading());

    const rows: readonly Element[] = [...document.querySelectorAll("button[nol-menu-item] .nol-menu-item-label")];
    expect([whileComing, rows.map(t => t.textContent?.trim())]).toEqual([true, expected]);
  });

  it("reports an open that fails for another reason, and a folder that can't be shown", async () => {
    const handled: unknown[] = [];
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    const failures: Error[] = [new Error("The window is gone."), new FileNotOpenedException("Noldova", "A code file doesn't open.")];
    screen.context.answer("openFileAsync", () => Promise.reject(failures.shift()));
    screen.context.answer("showInFolderAsync", () => Promise.reject(new Error("The folder is gone.")));
    await screen.untilEditorAsync();
    const openAsync = async (count: number): Promise<void> => {
      screen.find(".more").click();
      await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=open]")));
      document.querySelector<HTMLElement>("button[nol-menu-item][data-action=open]")?.click();
      await Wait.until(() => handled.length === count);
    };

    await openAsync(1);
    const shownFirst: number = screen.context.callsOf("showInFolderAsync").length;
    await openAsync(2);

    expect([handled.map(t => t instanceof Error ? t.message : t), shownFirst, screen.context.callsOf("showInFolderAsync").length])
      .toEqual([["The window is gone.", "The folder is gone."], 0, 1]);
  });
});
