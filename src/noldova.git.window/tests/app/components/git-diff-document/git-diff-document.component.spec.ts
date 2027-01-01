/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ApplicationRef, ErrorHandler, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { CoreConditions, EditKind, EditTransaction, TextEdit, TextPosition, TextRange, TextSelection } from "@noldova/code.editor";
import { DiffSide } from "@noldova/code.editor.diff";
import { DiffEditorComponent, DiffLayout } from "@noldova/code.editor.diff.angular";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { FileNotOpenedException, FileNotShownException, StatusBarItem } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitCode, GitFileTexts, type JsonValue, LineCounts, LineEndChange, StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitLanguagesAhead } from "../../../../src/app/services/git-languages-ahead.ts";
import { GitWindowPart } from "../../../../src/app/services/git-window-part.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitDiffScreen } from "../../../fixtures/git-diff-screen.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRunner } from "../../../fixtures/git-held-runner.fixture.ts";
import { IdlePage } from "../../../fixtures/idle-page.fixture.ts";
import { OtherWindow } from "../../../fixtures/other-window.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);

  it("says in one sentence that only the line endings changed, says it beside real changes too, and with the executable bit of the side it shows", async () => {
    const textsOf = (modified: string, lineEnds: LineEndChange | null): JsonValue => new GitFileTexts("src/a.ts", "one\ntwo\n", modified, false, false, undefined, lineEnds).toJson();
    let texts: JsonValue = textsOf("one\r\ntwo\r\n", LineEndChange.ToCrLf);
    let executable: boolean | null = null;
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": () => texts,
      "git.status": () => GitFixtures.status([new StatusEntry("src/a.ts", undefined, null, undefined, FileState.Modified, FileState.Modified, null, null,
        new LineCounts(0, 0), new LineCounts(0, 0), undefined, false, executable)], null, { fingerprint: `${String(executable)}${JSON.stringify(texts)}` }).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => screen.texts(".format").length === 1);
    const only: readonly string[] = screen.texts(".format");
    const showAsync = async (modified: string, lineEnds: LineEndChange | null, isExecutable: boolean | null, note: string): Promise<void> => {
      texts = textsOf(modified, lineEnds);
      executable = isExecutable;
      await screen.state.refreshAsync();
      screen.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await Wait.until(() => screen.texts(".format").join() === note);
    };

    expect(only).toEqual(["Only the line endings changed, from LF to CRLF."]);
    await showAsync("one\r\n2\r\n", LineEndChange.ToCrLf, null, "The line endings changed, from LF to CRLF.");
    await showAsync("one\r\ntwo\r\n", LineEndChange.ToCrLf, true, "The line endings changed, from LF to CRLF. The executable bit was added.");
    await showAsync("one\ntwo\n", null, true, "Only the executable bit was added.");
    await showAsync("one\n2\n", null, null, "");
    expect(screen.element.querySelector(".format")).toBeNull();
  });

  it("shows a change with the staged text on the left and the working tree on the right, side by side, under its name, its folder and a header over each side, and follows the document's folder", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => screen.texts(".nol-diff-editor-header-added").join() === "+1");

    expect(screen.sides()).toEqual(["one\ntwo\n", "one\n2\n", "Staged", "Working tree", false, DiffLayout.SideBySide]);
    expect([screen.texts(".nol-address-bar-crumbs .nol-address-bar-segment-label"),
      [...screen.element.querySelectorAll(".nol-diff-editor-header")].map(t => [...t.children].map(u => u.textContent).join(" "))])
      .toEqual([["src", "a.ts"], ["Staged −1", "Working tree +1 editable"]]);
    expect(new Set(screen.requested("git.fileTexts").map(t => JSON.stringify(t)))).toEqual(new Set([JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: false })]));
    expect(GitFolder.folder()).toBe(GitFixtures.folder);
  });

  it.each<[string, JsonValue | Error]>([
    ["its diff is there", changed.toJson()],
    ["it turns out to be binary", new GitFileTexts("src/a.ts", "", "", true, false).toJson()],
    ["it can't be read", new Error("The file can't be read.")]
  ])("holds the languages of the other files back while a file opens, until %s", async (_, answer) => {
    const page: IdlePage = IdlePage.start();
    const screen: GitDiffScreen = GitDiffScreen.render({}, false, ["git.fileTexts"]);
    TestBed.inject(GitLanguagesAhead).prepare(["b.py"]);
    const settle: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.fileTexts");
    await page.beIdleAsync();
    const whileOpening: readonly string[] = [...page.prepared];

    // The status that comes meanwhile has the texts read again, so every read gets the answer.
    const answerEachAsync = async (): Promise<never> => {
      for (;;)
        await screen.held.answerAsync("git.fileTexts", answer);
    };
    settle(answer);
    void answerEachAsync();
    await page.untilPreparedAsync(1);

    expect([whileOpening, page.prepared]).toEqual([[], ["python"]]);
  });

  it("shows a staged change with HEAD on the left and the index on the right, read-only, and saves nothing", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, true);
    await screen.untilEditorAsync();
    screen.type("x");
    await Wait.drainedAsync();

    expect(screen.sides()).toEqual(["one\ntwo\n", "xone\n2\n", "HEAD", "Staged", true, DiffLayout.SideBySide]);
    expect(screen.texts(".nol-diff-editor-header-label")).toEqual(["HEAD", "Staged"]);
    expect([new Set(screen.requested("git.fileTexts").map(t => JSON.stringify(t))), screen.requested("git.saveFile")])
      .toEqual([new Set([JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: true })]), []]);
  });

  it("shows a staged rename against the file it came from, only once the status names it, and after a refresh too, and its unstaged change against the index", async () => {
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "", changed.modified, false, false);
    const renamed: StatusEntry = new StatusEntry("src/a.ts", undefined, "old.ts", undefined, FileState.Renamed, FileState.Modified, null, null,
      new LineCounts(1, 1), new LineCounts(1, 1));
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": () => texts.toJson() }, true, ["git.status"]);
    await Wait.until(() => screen.requested("git.fileTexts").length > 0);
    await Wait.drainedAsync();
    const before: readonly unknown[] = screen.sides();
    texts = changed;
    await screen.held.answerAsync("git.status", GitFixtures.status([renamed]).toJson());
    await screen.untilEditorAsync();
    const first: readonly unknown[] = screen.sides().slice(0, 2);
    texts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\nthree\n", false, false);
    const refreshed: Promise<void> = screen.state.refreshAsync();
    await screen.held.answerAsync("git.status", GitFixtures.status([renamed], null, { fingerprint: "f2" }).toJson());
    await refreshed;
    await Wait.until(() => screen.sides()[1] === "one\nthree\n");
    const unstaged: GitDiffScreen = screen.openNext(false);
    await unstaged.untilEditorAsync();

    expect([before, first, screen.sides()[0]]).toEqual([[], ["one\ntwo\n", "one\n2\n"], "one\ntwo\n"]);
    expect(new Set(screen.requested("git.fileTexts").map(t => JSON.stringify(t)))).toEqual(new Set([
      JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: true }),
      JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: true, originalPath: "old.ts" }),
      JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: false })
    ]));
  });

  it("saves each edit of the working tree to the file, one save at a time and the newest text last", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, false, ["git.saveFile"]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const fingerprint: string | undefined = screen.state.status()?.fingerprint;

    screen.type("a");
    const first: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    screen.type("b");
    screen.type("c");
    first(null);
    await screen.held.answerAsync("git.saveFile", null);
    await Wait.drainedAsync();

    expect(screen.requested("git.saveFile")).toEqual([
      { folder: GitFixtures.folder, path: "src/a.ts", text: "aone\n2\n", expected: "one\n2\n", basedOn: fingerprint },
      { folder: GitFixtures.folder, path: "src/a.ts", text: "cbaone\n2\n", expected: "aone\n2\n", basedOn: fingerprint }
    ]);
  });

  it("keeps an edit made before the status reads and saves it once the status comes", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": null }, false, ["git.status"]);
    await screen.untilEditorAsync();

    screen.type("a");
    screen.type("b");
    await Wait.drainedAsync();
    const before: number = screen.requested("git.saveFile").length;
    await screen.held.answerAsync("git.status", GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)]).toJson());
    await Wait.until(() => screen.requested("git.saveFile").length === 1);
    await Wait.drainedAsync();

    expect([before, screen.requested("git.saveFile")]).toEqual([0, [expect.objectContaining({ text: "baone\n2\n", expected: "one\n2\n" })]]);
  });

  it("stops saving and reading when the file changed on disk since it read it, says so, and reads the file again from Reload", async () => {
    let texts: GitFileTexts = changed;
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": () => texts.toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Stale) });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.until(() => screen.texts(".changed-text").length === 1);
    const reads: number = screen.requested("git.fileTexts").length;
    screen.type("b");
    await screen.state.refreshAsync();
    await Wait.drainedAsync();
    const held: readonly unknown[] = [screen.requested("git.saveFile").length, screen.requested("git.fileTexts").length - reads, screen.sides()[1]];
    texts = new GitFileTexts("src/a.ts", "one\ntwo\n", "outside\n", false, false);
    screen.find(".reload").click();
    await Wait.until(() => screen.sides()[1] === "outside\n");

    expect([held, screen.texts(".changed-text"), screen.texts(".reload")]).toEqual([[1, 0, "baone\n2\n"], [], []]);
  });

  it("keeps the edits when Reload fails or another edit comes before the file does", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.saveFile": GitFixtures.failure(FailureCode.Stale) }, false, ["git.fileTexts"]);
    const handled: unknown[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    const initial = await screen.held.nextAsync("git.fileTexts");
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    initial(changed.toJson());
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.type("a");
    await Wait.until(() => screen.texts(".changed-text").length === 1);

    const broken = new Error("Cannot read the file.");
    screen.find(".reload").click();
    await screen.held.answerAsync("git.fileTexts", broken);
    await Wait.until(() => handled.length === 1);
    screen.find(".reload").click();
    const reload = await screen.held.nextAsync("git.fileTexts");
    screen.type("b");
    reload(changed.toJson());
    await Wait.drainedAsync();
    await screen.fixture.whenStable();

    expect([handled, screen.sides()[1], screen.texts(".changed-text")]).toEqual([[broken], "baone\n2\n", [Resources.fileChangedNote]]);
  });

  it("keeps typed text and its undo when the status moves after a failed save", async () => {
    let reads: number = 0;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: `f${++reads}` }).toJson(),
      "git.fileTexts": changed.toJson(),
      "git.saveFile": GitFixtures.failure(FailureCode.Refused, null, "The disk is full.")
    });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.editor()?.history().apply(new EditTransaction(new List([new TextEdit(TextRange.of(0, 0, 0, 0), "x")]), EditKind.Typing, 0,
      new List([new TextSelection(new TextPosition(0, 0))]), new List([new TextSelection(new TextPosition(0, 1))])));
    await Wait.until(() => screen.requested("git.saveFile").length === 1);
    await Wait.drainedAsync();
    const before = screen.state.status();
    const files = screen.requested("git.fileTexts").length;
    await screen.state.refreshAsync();
    expect(screen.state.status()).not.toBe(before);
    TestBed.inject(ApplicationRef).tick();
    await Wait.drainedAsync();
    await screen.fixture.whenStable();
    const typed: unknown = screen.sides()[1];
    const canUndo: boolean | undefined = screen.editor()?.history().canUndo;
    screen.editor()?.history().undo();

    expect([typed, canUndo, screen.sides()[1], screen.requested("git.fileTexts").length - files]).toEqual(["xone\n2\n", true, changed.modified, 0]);
  });

  it("keeps an edited preview and retries the unsaved text without another edit", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, false, ["git.saveFile"]);
    screen.context.allow("keepDocument");
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("x");
    await screen.held.answerAsync("git.saveFile", GitFixtures.failure(FailureCode.Refused, null, "The disk is full."));
    await Wait.drainedAsync();
    await screen.fixture.whenStable();
    expect(screen.texts(".save-failure")).toEqual(["Not saved. The disk is full."]);
    const retry = screen.find(".retry");
    retry.focus();
    retry.click();
    const reject = await screen.held.nextAsync("git.saveFile");
    await screen.fixture.whenStable();
    expect([screen.element.querySelector(".retry") === retry, document.activeElement === retry, screen.texts(".save-failure")])
      .toEqual([true, true, ["Not saved. The disk is full."]]);
    reject(GitFixtures.failure(FailureCode.Refused, null, "The disk is full."));
    await Wait.drainedAsync();
    await screen.fixture.whenStable();
    expect(document.activeElement).toBe(retry);
    retry.click();
    retry.click();
    await screen.held.answerAsync("git.saveFile", null);
    await Wait.drainedAsync();
    await screen.fixture.whenStable();

    expect([screen.context.callsOf("keepDocument").length, screen.texts(".save-failure"), screen.requested("git.saveFile")])
      .toEqual([1, [], Array(3).fill(expect.objectContaining({ text: "xone\n2\n", expected: changed.modified }))]);
  });

  it("asks before closing only the diff whose text is still unsaved", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerOpenDocuments(context);
    context.answer("registerStatusBarItem", t => new StatusBarItem(t, () => undefined));
    const part: GitWindowPart = new GitWindowPart();
    await part.activateAsync(context);
    onTestFinished(() => part.deactivateAsync());
    const check = context.callsOf("registerCloseCheck").find(t => t[0] === Resources.diffDocumentName)?.[1];
    if (!Object.isFunction(check))
      throw new Error("No close check for a diff.");
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Refused) });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
    let discard: boolean = false;
    screen.context.answer("confirmAsync", async () => discard);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const instance: string = screen.fixture.componentInstance.instance();
    const clean = await check(instance);
    screen.type("x");
    await Wait.until(() => screen.requested("git.saveFile").length === 1);
    await Wait.drainedAsync();
    const other = await check(new GitDiffTarget(GitFixtures.folder, "src/b.ts", false).toInstance());
    const cancelled = await check(instance);
    discard = true;

    expect([clean, other, cancelled, await check(instance), screen.context.callsOf("confirmAsync").length]).toEqual([true, true, false, true, 2]);
  });

  it("reports a save that fails and saves again on the next edit", async () => {
    const handled: unknown[] = [];
    const broken: Error = new Error("The channel closed.");
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": broken });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.until(() => handled.length === 1);
    screen.type("b");
    await Wait.until(() => handled.length === 2);

    expect([handled, screen.requested("git.saveFile").length]).toEqual([[broken, broken], 2]);
  });

  it("reads the file again when the status moves, keeping the open diff while the texts are the same and showing new texts when they change", async () => {
    let texts: GitFileTexts = changed;
    let reads: number = 0;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: `f${++reads}` }).toJson(),
      "git.fileTexts": () => texts.toJson()
    });
    await screen.untilEditorAsync();
    const first: unknown = screen.editor()?.diff();
    await screen.state.refreshAsync();
    await Wait.until(() => screen.requested("git.fileTexts").length === 2);
    await Wait.drainedAsync();
    const kept: boolean = screen.editor()?.diff() === first;
    texts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\nthree\n", false, false);
    await screen.state.refreshAsync();
    await Wait.until(() => screen.sides()[1] === "one\nthree\n");

    expect([kept, screen.editor()?.diff() === first]).toEqual([true, false]);
  });

  it("keeps the open diff, its caret and its undo when a carriage-return file reads back after a save with only its new line's ending changed", async () => {
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\r\ntwo\r\n", "one\r\n2\r\n", false, false);
    let reads: number = 0;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: `f${++reads}` }).toJson(),
      "git.fileTexts": () => texts.toJson(),
      "git.saveFile": null
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const first: unknown = screen.editor()?.diff();

    screen.type("x\n");
    await Wait.until(() => screen.requested("git.saveFile").length === 1);
    await Wait.drainedAsync();
    texts = new GitFileTexts("src/a.ts", "one\r\ntwo\r\n", "x\r\none\r\n2\r\n", false, false);
    const before: number = screen.requested("git.fileTexts").length;
    await screen.state.refreshAsync();
    await Wait.until(() => screen.requested("git.fileTexts").length > before);
    await Wait.drainedAsync();

    expect([screen.editor()?.diff() === first, screen.sides()[1]]).toEqual([true, "x\none\r\n2\r\n"]);
  });

  it("shows a file deleted from the working tree read-only and saves nothing when its side changes", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, true).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.drainedAsync();

    expect([screen.sides()[4], screen.requested("git.saveFile")]).toEqual([true, []]);
  });

  it("shows a deleted file again, editable, when it comes back empty, and saves its edits", async () => {
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, true);
    let reads: number = 0;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: `f${++reads}` }).toJson(),
      "git.fileTexts": () => texts.toJson(),
      "git.saveFile": null
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const first: unknown = screen.editor()?.diff();
    texts = new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, false);
    await screen.state.refreshAsync();
    await Wait.until(() => screen.editor()?.diff() !== first);

    screen.type("a");
    await Wait.until(() => screen.requested("git.saveFile").length === 1);

    expect(screen.sides()[4]).toBe(false);
  });

  it("shows the newest read's texts when an older read answers after it", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({}, false, ["git.fileTexts"]);
    const older: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.fileTexts");
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    older(new GitFileTexts("src/a.ts", "one\ntwo\n", "older\n", false, false).toJson());
    await Wait.drainedAsync();

    expect(screen.sides().slice(0, 2)).toEqual(["one\ntwo\n", "one\n2\n"]);
  });

  it("keeps the newest read's texts when an older read fails after it", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({}, false, ["git.fileTexts"]);
    const older: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.fileTexts");
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    older(new Error("The channel closed."));
    await Wait.drainedAsync();

    expect([screen.texts(".failure"), screen.sides().slice(0, 2)]).toEqual([[], ["one\ntwo\n", "one\n2\n"]]);
  });

  it("reads a file of a folder the Git view doesn't show once, leaving that folder's status aside", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, false, [], signal(false), "/other");
    await screen.untilEditorAsync();
    await screen.state.refreshAsync();
    await Wait.drainedAsync();

    expect([GitFolder.folder() === "/other", screen.requested("git.fileTexts")]).toEqual([false, [{ folder: "/other", path: "src/a.ts", staged: false }]]);
  });

  it("says a binary file in place of the diff", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "", "", true, false).toJson() });
    await Wait.until(() => screen.texts(".quiet").length === 1);

    expect([screen.texts(".quiet"), screen.editor()]).toEqual([["This file is binary or too large to compare."], null]);
  });

  it("says a failed read in place of the diff", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new Error("The channel closed.") });
    await Wait.until(() => screen.texts(".failure").length === 1);

    expect([screen.texts(".failure").length, screen.editor()]).toEqual([1, null]);
  });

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

  it.each([
    ["an untracked file", false, FileState.Untracked, FileState.Untracked, new GitFileTexts("src/a.ts", "", "one\n", false, false), DiffSide.Original, ["Working tree"]],
    ["a file deleted from the working tree", false, FileState.Unmodified, FileState.Deleted, new GitFileTexts("src/a.ts", "one\n", "", false, true), DiffSide.Modified, ["Staged"]],
    ["a file added to the index", true, FileState.Added, FileState.Unmodified, new GitFileTexts("src/a.ts", "", "one\n", false, false), DiffSide.Original, ["Staged"]],
    ["a file deleted from the index", true, FileState.Deleted, FileState.Unmodified, new GitFileTexts("src/a.ts", "one\n", "", false, false), DiffSide.Modified, ["HEAD"]],
    ["a file added to the index and changed since", false, FileState.Added, FileState.Modified, changed, null, ["Staged", "Working tree"]],
    ["a modified file", false, FileState.Unmodified, FileState.Modified, changed, null, ["Staged", "Working tree"]]
  ] as const)("shows %s with the side it lacks missing, side by side otherwise, under a header for each side it shows", async (_case, staged, index, worktree, texts, missing, labels) => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": texts.toJson(), "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", index, worktree)]).toJson() }, staged);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    await Wait.until(() => screen.editor()?.diff().missingSide === missing);

    expect([screen.sides()[5], [...screen.element.querySelectorAll(".nol-diff-editor-header-label")].map(t => t.textContent),
      screen.element.querySelectorAll(".nol-diff-editor-pane").length]).toEqual([DiffLayout.SideBySide, labels, labels.length]);
  });

  it.each([
    ["an untracked file", false, FileState.Untracked, FileState.Untracked, new GitFileTexts("src/a.ts", "", "one\n", false, false), ["Working tree"]],
    ["a file deleted from the index", true, FileState.Deleted, FileState.Unmodified, new GitFileTexts("src/a.ts", "one\n", "", false, false), ["HEAD"]]
  ] as const)("draws %s first with its one side, waiting for the status that says the other is missing", async (_case, staged, index, worktree, texts,
    labels) => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": texts.toJson() }, staged, ["git.status"]);
    const panes: number[] = [];
    const drawn: MutationObserver = new MutationObserver(() => panes.push(screen.element.querySelectorAll(".nol-diff-editor-pane").length));
    drawn.observe(screen.element, { childList: true, subtree: true });
    onTestFinished(() => drawn.disconnect());
    await Wait.until(() => screen.requested("git.fileTexts").length > 0);
    await Wait.drainedAsync();
    const waiting: boolean = Object.isNull(screen.editor());

    await screen.held.answerAsync("git.status", GitFixtures.status([GitFixtures.entry("src/a.ts", index, worktree)]).toJson());
    await screen.untilEditorAsync();
    await screen.fixture.whenStable();

    expect([waiting, Math.max(...panes), [...screen.element.querySelectorAll(".nol-diff-editor-header-label")].map(t => t.textContent)])
      .toEqual([true, 1, labels]);
  });

  it("draws a file gone from the working tree with its original side alone at once, before the status comes", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "one\n", "", false, true).toJson() }, false, ["git.status"]);
    await screen.untilEditorAsync();
    await screen.fixture.whenStable();

    expect([Object.isNull(screen.state.status()), screen.editor()?.diff().missingSide, screen.element.querySelectorAll(".nol-diff-editor-pane").length])
      .toEqual([true, DiffSide.Modified, 1]);
  });

  it("keeps both sides of a file the status calls deleted while the text it read still has both, until a read finds it gone", async () => {
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\n", "two\n", false, false);
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": () => texts.toJson(),
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, texts.missing ? FileState.Deleted : FileState.Modified)]).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const editor: DiffEditorComponent | null = screen.editor();
    screen.state.status.set(GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Deleted)]));
    await Wait.drainedAsync();
    const held: readonly unknown[] = [screen.editor() === editor, screen.editor()?.diff().missingSide, screen.element.querySelectorAll(".nol-diff-editor-pane").length];

    texts = new GitFileTexts("src/a.ts", "one\n", "", false, true);
    await screen.state.refreshAsync();
    await Wait.until(() => screen.editor()?.diff().missingSide === DiffSide.Modified);

    expect([held, screen.element.querySelectorAll(".nol-diff-editor-pane").length]).toEqual([[true, null, 2], 1]);
  });

  it("redraws a side that went missing during a failed save only after the retry succeeds", async () => {
    let worktree: FileState = FileState.Modified;
    const screen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "", "one\n", false, false).toJson(),
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, worktree)]).toJson() }, false, ["git.saveFile"]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    await screen.typeAndCompareAsync("x");
    await screen.held.answerAsync("git.saveFile", GitFixtures.failure(FailureCode.Refused));
    await Wait.until(() => screen.texts(".save-failure").length === 1);

    worktree = FileState.Untracked;
    await screen.state.refreshAsync();
    await screen.fixture.whenStable();
    expect([screen.editor()?.diff().missingSide, screen.sides()[1]]).toEqual([null, "xone\n"]);
    screen.find(".retry").click();
    await screen.held.answerAsync("git.saveFile", null);
    await Wait.drainedAsync();
    await screen.fixture.whenStable();

    expect([screen.editor()?.diff().missingSide, screen.sides()[1]]).toEqual([DiffSide.Original, "xone\n"]);
  });

  it("draws the file again with its missing side once a later status says it has one, keeping its text", async () => {
    let worktree: FileState = FileState.Modified;
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "", "one\n\ntwo\n", false, false).toJson(),
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", worktree === FileState.Untracked ? FileState.Untracked : FileState.Unmodified, worktree)]).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()) && screen.element.querySelectorAll(".nol-diff-editor-pane").length === 2);
    const before: unknown = screen.editor()?.diff().missingSide;

    worktree = FileState.Untracked;
    await screen.state.refreshAsync();
    await Wait.until(() => screen.editor()?.diff().missingSide === DiffSide.Original && screen.element.querySelectorAll(".nol-diff-editor-pane").length === 1);

    expect([before, screen.editor()?.diff().changes.select(t => [t.originalLength, t.modifiedLength]).toArray(), screen.sides()[1],
      [...screen.element.querySelectorAll(".nol-diff-editor-header-label")].map(t => t.textContent)])
      .toEqual([null, [[0, 3]], "one\n\ntwo\n", ["Working tree"]]);
  });

  it.each([[false, "Worktree"], [true, "Staged"]] as const)("offers to load a file's text a partial clone left out, and shows its diff once it is loaded, staged %s", async (staged, kind) => {
    let isLoaded: boolean = false;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.fileTexts": () => isLoaded ? changed.toJson() : GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing),
      "git.loadDiff": () => {
        isLoaded = true;
        return null;
      }
    }, staged);
    await Wait.until(() => !Object.isNull(screen.element.querySelector("nol-git-content-missing")));
    const offered: readonly unknown[] = [screen.texts(".failure"), screen.editor()];

    screen.find("nol-git-content-missing button").click();
    await screen.untilEditorAsync();

    expect([offered, screen.element.querySelector("nol-git-content-missing"), screen.sides().slice(0, 2)]).toEqual([[[], null], null, ["one\ntwo\n", "one\n2\n"]]);
    expect(screen.context.callsOf("requestAsync").filter(t => t[0] === "git.loadDiff").map(t => t[1])).toEqual([{ folder: GitFixtures.folder, scope: { kind }, path: "src/a.ts" }]);
  });

  it.each([[null], ["The host can't be reached."]])("keeps its load through a status that reads the file again, and shows what came of it (failure: %s)", async failure => {
    let isLoaded: boolean = false;
    let fingerprint: string = "f1";
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.status": () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint }).toJson(),
      "git.fileTexts": () => isLoaded ? changed.toJson() : GitFixtures.failure(FailureCode.Unavailable, GitCode.ContentMissing)
    }, false, ["git.loadDiff"]);
    const button = (): HTMLButtonElement | null => screen.element.querySelector<HTMLButtonElement>("nol-git-content-missing button");
    const countOf = (method: string): number => screen.context.callsOf("requestAsync").filter(t => t[0] === method).length;
    await Wait.until(() => !Object.isNull(button()) && !Object.isNull(screen.state.status()));
    await Wait.drainedAsync();

    button()?.click();
    await Wait.until(() => button()?.disabled === true);
    const reads: number = countOf("git.fileTexts");
    fingerprint = "f2";
    await screen.state.refreshAsync();
    await Wait.until(() => countOf("git.fileTexts") > reads);
    await Wait.drainedAsync();
    const during: unknown = button()?.disabled;
    isLoaded = Object.isNull(failure);
    await screen.held.answerAsync("git.loadDiff", Object.isNull(failure) ? null : GitFixtures.lost(failure));
    await Wait.until(() => !Object.isNull(screen.element.querySelector(".nol-diff-editor-pane, nol-git-content-missing [role=alert]")));

    expect([during, screen.texts("nol-git-content-missing [role=alert]"), Object.isNull(screen.editor())]).toEqual([true, Object.isNull(failure) ? [] : [failure], !isLoaded]);
    expect(countOf("git.loadDiff")).toBe(1);
  });
});
