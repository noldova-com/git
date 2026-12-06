/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type DebugElement, ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { TextEdit, TextRange } from "@noldova/code.editor";
import { DiffEditorComponent, DiffLayout } from "@noldova/code.editor.diff.angular";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitFileTexts, type JsonValue } from "@noldova/git.protocol";
import { describe, expect, it, vi } from "vitest";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);

  class Screen {
    public readonly context: FakeWindowPartContext;
    public readonly fixture: ComponentFixture<GitDiffDocumentComponent>;
    public readonly held: GitHeldRequests;

    public constructor(context: FakeWindowPartContext, fixture: ComponentFixture<GitDiffDocumentComponent>, held: GitHeldRequests) {
      this.context = context;
      this.fixture = fixture;
      this.held = held;
    }

    public get state(): GitViewStateService {
      return this.fixture.debugElement.injector.get(GitViewStateService);
    }

    public get element(): HTMLElement {
      return this.fixture.nativeElement;
    }

    public static render(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>, staged: boolean = false, held: readonly string[] = [],
      active: WritableSignal<boolean> = signal(true), folder: string = GitFixtures.folder): Screen {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const requests: GitHeldRequests = new GitHeldRequests(context, held, {
        ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)]).toJson(), ...answers
      });
      GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }]);
      const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
      fixture.componentRef.setInput("instance", new GitDiffTarget(folder, "src/a.ts", staged).toInstance());
      fixture.autoDetectChanges();
      document.body.append(fixture.nativeElement);
      return new Screen(context, fixture, requests);
    }

    public texts(selector: string): readonly string[] {
      return [...this.element.querySelectorAll(selector)].map(t => (t.textContent ?? "").replace(/\s+/gu, " ").trim());
    }

    public find<T extends HTMLElement = HTMLElement>(selector: string): T {
      const found: T | null = this.element.querySelector<T>(selector);
      if (Object.isNull(found))
        throw new Error(`Nothing matches ${selector}.`);
      return found;
    }

    public editor(): DiffEditorComponent | null {
      const found: DebugElement | null = this.fixture.debugElement.query(By.directive(DiffEditorComponent));
      return Object.isNull(found) ? null : found.injector.get(DiffEditorComponent);
    }

    public sides(): readonly unknown[] {
      const editor: DiffEditorComponent | null = this.editor();
      return Object.isNull(editor) ? [] : [editor.diff().original.text(), editor.diff().modified.text(), editor.originalLabel(), editor.modifiedLabel(), editor.readOnly(),
        editor.layout()];
    }

    public type(text: string): void {
      const editor: DiffEditorComponent | null = this.editor();
      editor?.diff().modified.apply(new List([new TextEdit(TextRange.of(0, 0, 0, 0), text)]));
    }

    public requested(method: string): readonly unknown[] {
      return this.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
    }

    public async untilEditorAsync(): Promise<void> {
      await Wait.until(() => !Object.isNull(this.editor()));
    }
  }

  it("shows a change with the index on the left and the working tree on the right, side by side, titled for its sides, and follows the document's folder", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson() });
    await screen.untilEditorAsync();

    expect(screen.sides()).toEqual(["one\ntwo\n", "one\n2\n", "Index", "Working Tree", false, DiffLayout.SideBySide]);
    expect([screen.texts(".path"), screen.texts(".sides")]).toEqual([["src/a.ts"], ["Index ↔ Working Tree"]]);
    expect(new Set(screen.requested("git.fileTexts").map(t => JSON.stringify(t)))).toEqual(new Set([JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: false })]));
    expect(GitFolder.folder()).toBe(GitFixtures.folder);
  });

  it("shows a staged change with HEAD on the left and the index on the right, read-only, and saves nothing", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson() }, true);
    await screen.untilEditorAsync();
    screen.type("x");
    await Wait.drainedAsync();

    expect(screen.sides()).toEqual(["one\ntwo\n", "xone\n2\n", "HEAD", "Index", true, DiffLayout.SideBySide]);
    expect(screen.texts(".sides")).toEqual(["HEAD ↔ Index"]);
    expect([new Set(screen.requested("git.fileTexts").map(t => JSON.stringify(t))), screen.requested("git.saveFile")])
      .toEqual([new Set([JSON.stringify({ folder: GitFixtures.folder, path: "src/a.ts", staged: true })]), []]);
  });

  it("saves each edit of the working tree to the file, one save at a time and the newest text last", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson() }, false, ["git.saveFile"]);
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
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": null }, false, ["git.status"]);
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
    const screen: Screen = Screen.render({ "git.fileTexts": () => texts.toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Stale) });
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

  it("reports a save that fails and saves again on the next edit", async () => {
    const handled: unknown[] = [];
    const broken: Error = new Error("The channel closed.");
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": broken });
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
    const screen: Screen = Screen.render({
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
    const screen: Screen = Screen.render({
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
    const screen: Screen = Screen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, true).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.drainedAsync();

    expect([screen.sides()[4], screen.requested("git.saveFile")]).toEqual([true, []]);
  });

  it("shows a deleted file again, editable, when it comes back empty, and saves its edits", async () => {
    let texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, true);
    let reads: number = 0;
    const screen: Screen = Screen.render({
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
    const screen: Screen = Screen.render({}, false, ["git.fileTexts"]);
    const older: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.fileTexts");
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    older(new GitFileTexts("src/a.ts", "one\ntwo\n", "older\n", false, false).toJson());
    await Wait.drainedAsync();

    expect(screen.sides().slice(0, 2)).toEqual(["one\ntwo\n", "one\n2\n"]);
  });

  it("keeps the newest read's texts when an older read fails after it", async () => {
    const screen: Screen = Screen.render({}, false, ["git.fileTexts"]);
    const older: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.fileTexts");
    await screen.held.answerAsync("git.fileTexts", changed.toJson());
    await screen.untilEditorAsync();
    older(new Error("The channel closed."));
    await Wait.drainedAsync();

    expect([screen.texts(".failure"), screen.sides().slice(0, 2)]).toEqual([[], ["one\ntwo\n", "one\n2\n"]]);
  });

  it("reads a file of a folder the Git view doesn't show once, leaving that folder's status aside", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson() }, false, [], signal(false), "/other");
    await screen.untilEditorAsync();
    await screen.state.refreshAsync();
    await Wait.drainedAsync();

    expect([GitFolder.folder() === "/other", screen.requested("git.fileTexts")]).toEqual([false, [{ folder: "/other", path: "src/a.ts", staged: false }]]);
  });

  it("says a binary file in place of the diff", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "", "", true, false).toJson() });
    await Wait.until(() => screen.texts(".quiet").length === 1);

    expect([screen.texts(".quiet"), screen.editor()]).toEqual([["This file is binary or too large to compare."], null]);
  });

  it("says a failed read in place of the diff", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": new Error("The channel closed.") });
    await Wait.until(() => screen.texts(".failure").length === 1);

    expect([screen.texts(".failure").length, screen.editor()]).toEqual([1, null]);
  });

  it("moves to the next and the previous change from its buttons, disabled until the diff shows", async () => {
    const screen: Screen = Screen.render({ "git.fileTexts": changed.toJson() }, false, ["git.fileTexts"]);
    await Wait.until(() => screen.element.querySelectorAll(".actions button").length === 2);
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
});
