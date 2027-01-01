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
import { ConflictChoice, MergeEditorComponent } from "@noldova/code.editor.merge.angular";
import { TextMateHighlighter } from "@noldova/code.editor.textmate";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import {
  ConflictKind, ConflictResolution, FailureCode, FileState, GitConflict, GitMarkerCheck, GitOperation, GitPrediction, type GitStatus, type JsonValue, OperationKind,
  PredictionOutcome, type StatusEntry
} from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitConflictDetailComponent } from "../../../../src/app/components/git-conflict-detail/git-conflict-detail.component.ts";
import { GitConflictsComponent } from "../../../../src/app/components/git-conflicts/git-conflicts.component.ts";
import { GitResolvedBy } from "../../../../src/app/enums/git-resolved-by.ts";
import { GitLanguagesAhead } from "../../../../src/app/services/git-languages-ahead.ts";
import { GitResolving } from "../../../../src/app/services/git-resolving.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { IdlePage } from "../../../fixtures/idle-page.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitConflictsComponent", () => {
  const mergeHead: string = "c0ffee0123456789abcdef0123456789abcdef01";
  const merge: GitOperation = new GitOperation(OperationKind.Merge, mergeHead, "Merge branch 'feature'");
  const both: GitConflict = new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", "m\n", "main", "feature", null, null, false, false);
  const bothC: GitConflict = new GitConflict("c.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours c\n", "theirs c\n", "m\n", "main", "feature", null, null, false, false);

  const statusOf = (entries: readonly StatusEntry[], fingerprint: string, operation: GitOperation | null = merge): GitStatus =>
    GitFixtures.status(entries, null, { operation, fingerprint });

  const marked: GitConflict = new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n",
    "<<<<<<< main\nours\n=======\ntheirs\n>>>>>>> feature\n", "main", "feature", null, null, false, false);

  const labelOf = (button: HTMLElement): string =>
    (button.textContent ?? "").replace(button.querySelector("[nolButtonIcon]")?.textContent ?? "", "").trim();
  const twice: string = "<<<<<<< main\nours 1\n=======\ntheirs 1\n>>>>>>> feature\nkept\n<<<<<<< main\nours 2\n=======\ntheirs 2\n>>>>>>> feature\n";

  const conflictEntry = (path: string, kind: ConflictKind = ConflictKind.BothModified): StatusEntry =>
    GitFixtures.entry(path, FileState.Unmodified, FileState.Unmodified, null, kind);

  class Screen {
    public readonly context: FakeWindowPartContext;
    public readonly fixture: ComponentFixture<GitConflictsComponent>;
    public readonly view: ComponentFixture<GitConflictDetailComponent>;
    public readonly folder: WritableSignal<string | null>;
    public readonly held: GitHeldRequests;

    public constructor(context: FakeWindowPartContext, fixture: ComponentFixture<GitConflictsComponent>, view: ComponentFixture<GitConflictDetailComponent>,
      folder: WritableSignal<string | null>, held: GitHeldRequests) {
      this.context = context;
      this.fixture = fixture;
      this.view = view;
      this.folder = folder;
      this.held = held;
    }

    public get state(): GitViewStateService {
      return this.fixture.debugElement.injector.get(GitViewStateService);
    }

    public get element(): HTMLElement {
      return this.fixture.nativeElement;
    }

    public get viewElement(): HTMLElement {
      return this.view.nativeElement;
    }

    public static render(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>, instance: string = GitFixtures.folder,
      held: readonly string[] = [], active: WritableSignal<boolean> = signal(true)): Screen {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const requests: GitHeldRequests = new GitHeldRequests(context, held, { ...GitFixtures.watching, "git.markerCheck": new GitMarkerCheck([]).toJson(), ...answers });
      const folder: WritableSignal<string | null> = GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }]);
      onTestFinished(() => {
        GitResolving.opened.set(new Map());
        GitResolving.resolutions.set(new Map());
      });
      const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
      fixture.componentRef.setInput("instance", instance);
      fixture.autoDetectChanges();
      const view: ComponentFixture<GitConflictDetailComponent> = TestBed.createComponent(GitConflictDetailComponent);
      view.componentRef.setInput("instance", "selected");
      view.autoDetectChanges();
      document.body.append(fixture.nativeElement);
      return new Screen(context, fixture, view, folder, requests);
    }

    public all(selector: string): readonly Element[] {
      return [...this.element.querySelectorAll(selector), ...this.viewElement.querySelectorAll(selector)];
    }

    public texts(selector: string): readonly string[] {
      return this.all(selector).map(t => (t.textContent ?? "").replace(/\s+/gu, " ").trim());
    }

    public find<T extends HTMLElement = HTMLElement>(selector: string): T {
      const found: T | null = this.element.querySelector<T>(selector);
      if (Object.isNull(found))
        throw new Error(`Nothing matches ${selector}.`);
      return found;
    }

    public untilAsync(done: () => boolean): Promise<void> {
      if (done())
        return Promise.resolve();
      return new Promise(resolve => {
        const observer: MutationObserver = new MutationObserver(() => {
          if (!done())
            return;
          observer.disconnect();
          resolve();
        });
        observer.observe(this.element, { attributes: true, characterData: true, childList: true, subtree: true });
        observer.observe(this.viewElement, { attributes: true, characterData: true, childList: true, subtree: true });
      });
    }

    public editor(): MergeEditorComponent | null {
      const found: DebugElement | null = this.fixture.debugElement.query(By.directive(MergeEditorComponent));
      return Object.isNull(found) ? null : found.injector.get(MergeEditorComponent);
    }

    public sides(): readonly (string | null)[] {
      const editor: MergeEditorComponent | null = this.editor();
      return Object.isNull(editor) ? [] : [editor.ours(), editor.theirs()];
    }

    // The controls that take one conflict from a side: ours is side 0, theirs side 1.
    public takes(side: number): readonly HTMLElement[] {
      return [...this.element.querySelectorAll(".nol-merge-editor-pane")[side]?.querySelectorAll<HTMLElement>(".nol-code-editor-action") ?? []]
        .filter(t => [...t.childNodes].some(n => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() === "Take"));
    }

    // Types at the start of a line of the result, as a person who clicks there does.
    public typeAt(line: number, text: string): void {
      const result: HTMLElement = this.find(".nol-merge-editor-result");
      const box: DOMRect | undefined = result.querySelectorAll(".nol-code-editor-line")[line]?.getBoundingClientRect();
      if (Object.isUndefined(box))
        throw new Error(`The result has no line ${line}.`);
      result.querySelector(".nol-code-editor-scroller")?.dispatchEvent(
        new MouseEvent("mousedown", { clientX: box.left + 1, clientY: box.top + box.height / 2, bubbles: true, cancelable: true, button: 0 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      result.querySelector("textarea")?.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, cancelable: true }));
    }

    public requested(method: string): readonly unknown[] {
      return this.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
    }
  }

  it("heads the screen with the operation, its progress, abort and a commit held while conflicts remain, lists its files, and shows the opened file's sides", async () => {
    GitResolving.open(GitFixtures.folder, "c.ts");
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts"), conflictEntry("c.ts"), GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)], "f1").toJson(),
      "git.conflict": new GitConflict("c.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours c\n", "theirs c\n", "m\n", "main", "feature", null, null, false, false).toJson()
    });

    await Wait.until(() => screen.sides().length > 0);

    expect(screen.texts(".operation-text")).toEqual(["Merging feature into main · 0 of 2 files resolved"]);
    expect([labelOf(screen.find(".abort")), screen.find<HTMLButtonElement>(".abort").disabled]).toEqual(["Abort merge", false]);
    expect([labelOf(screen.find(".continue")), screen.find<HTMLButtonElement>(".continue").disabled]).toEqual(["Commit the merge", true]);
    expect(screen.texts(".group")).toEqual(["Conflicts 2", "Merged cleanly 1"]);
    expect(screen.texts(".file .name")).toEqual(["a.ts", "c.ts", "b.ts"]);
    expect(screen.texts(".file.selected .name")).toEqual(["c.ts"]);
    expect([screen.editor()?.oursLabel(), screen.editor()?.theirsLabel()]).toEqual(["main", "feature"]);
    expect(screen.sides()).toEqual(["ours c\n", "theirs c\n"]);
    expect([screen.element.querySelector(".delete"), screen.element.querySelector(".note-line")]).toEqual([null, null]);
    expect(screen.requested("git.conflict")).toEqual([{ folder: GitFixtures.folder, path: "c.ts" }]);
  });

  it.each<[string, JsonValue | Error]>([
    ["its sides are there", marked.toJson()],
    ["it can't be read", new Error("The file can't be read.")]
  ])("holds the languages of the other files back while a file in conflict opens, until %s", async (_, answer) => {
    const page: IdlePage = IdlePage.start();
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson() }, GitFixtures.folder, ["git.conflict"]);
    const settle: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.conflict");
    TestBed.inject(GitLanguagesAhead).prepare(["b.py"]);
    await page.beIdleAsync();
    const whileOpening: readonly string[] = [...page.prepared];

    settle(answer);
    await page.untilPreparedAsync(1);

    expect([whileOpening, page.prepared]).toEqual([[], ["python"]]);
  });

  it("heads files left in conflict with no operation, as a stash that conflicts leaves them, with their progress and no abort or commit, and resolves them", async () => {
    let status: GitStatus = statusOf([conflictEntry("a.ts")], "f1", null);
    const screen: Screen = Screen.render({
      "git.status": () => status.toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, null, "b\n", "ours a\n", "stashed a\n", "m\n", "main", "Incoming", null, null, false, false).toJson(),
      "git.resolveConflict": () => {
        status = statusOf([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], "f2", null);
        return null;
      }
    });
    await Wait.until(() => screen.sides().length > 0);

    expect(screen.texts(".operation-text")).toEqual(["Resolving conflicts on main · 0 of 1 file resolved"]);
    expect([screen.element.querySelector(".abort"), screen.element.querySelector(".continue")]).toEqual([null, null]);
    expect([screen.texts(".group"), screen.sides()]).toEqual([["Conflicts 1"], ["ours a\n", "stashed a\n"]]);
    expect(screen.requested("git.markerCheck")).toEqual([{ folder: GitFixtures.folder }]);

    screen.find<HTMLButtonElement>(".take-ours").click();
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".quiet")));

    expect(screen.requested("git.resolveConflict")).toEqual([{ folder: GitFixtures.folder, path: "a.ts", resolution: "Ours", text: null, basedOn: "f1" }]);
    expect(screen.texts(".quiet")).toEqual(["No merge, rebase, cherry-pick or revert is in progress, and no file is in conflict."]);
    expect(GitResolving.resolutionsOf(GitFixtures.folder).size).toBe(0);
  });

  it("sets the operation's bar right under the title bar, with 0.25rem at the sides and the bottom", async () => {
    const rem = (pixels: number): number => pixels / Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("c.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("c.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours c\n", "theirs c\n", "m\n", "main", "feature", null, null, false, false).toJson()
    });
    screen.element.style.height = "30rem";
    await Wait.until(() => screen.sides().length > 0);
    const host: DOMRect = screen.element.getBoundingClientRect();
    const operation: DOMRect = screen.element.querySelector(".operation")?.getBoundingClientRect() ?? host;
    const body: DOMRect = screen.element.querySelector(".body")?.getBoundingClientRect() ?? host;

    expect([rem(operation.top - host.top), rem(operation.left - host.left), rem(host.right - operation.right), rem(host.bottom - body.bottom)]).toEqual([0, 0.25, 0.25, 0.25]);
  });

  it("resolves the file with one side, moves it to Resolved with that side's name, then commits the operation, or aborts it", async () => {
    let status: GitStatus = statusOf([conflictEntry("a.ts")], "f1");
    const screen: Screen = Screen.render({
      "git.status": () => status.toJson(), "git.conflict": both.toJson(), "git.resolveConflict": () => {
        status = statusOf([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], "f2");
        return null;
      }, "git.continueOperation": null, "git.abortOperation": null
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".take-theirs")));

    screen.find<HTMLButtonElement>(".take-theirs").click();
    await screen.untilAsync(() => screen.texts(".group").includes("Resolved 1"));

    expect(screen.requested("git.resolveConflict")).toEqual([{ folder: GitFixtures.folder, path: "a.ts", resolution: "Theirs", text: null, basedOn: "f1" }]);
    expect(screen.texts(".group")).toEqual(["Conflicts 0", "Resolved 1"]);
    expect([screen.texts(".file.resolved .name"), screen.texts(".file.resolved .note")]).toEqual([["a.ts"], ["theirs"]]);
    expect(screen.texts(".operation-text")).toEqual(["Merging feature into main · 1 of 1 file resolved"]);
    expect(screen.texts(".quiet")).toEqual(["Every conflict is resolved. Commit to finish."]);
    expect(screen.find<HTMLButtonElement>(".continue").disabled).toBe(false);

    screen.find<HTMLButtonElement>(".continue").click();
    await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.continueOperation").length === 1);
    screen.find<HTMLButtonElement>(".abort").click();
    await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.abortOperation").length === 1);

    expect([screen.requested("git.continueOperation"), screen.requested("git.abortOperation")])
      .toEqual([[{ folder: GitFixtures.folder, basedOn: "f2" }], [{ folder: GitFixtures.folder, basedOn: "f2" }]]);
  });

  it.each([OperationKind.CherryPick, OperationKind.Revert])("offers Skip in place of the commit once a %s has nothing left to commit, says so, and offers the commit again once a change is staged",
    async kind => {
      const operation: GitOperation = new GitOperation(kind, "ab".repeat(20), "Draw lanes");
      let entries: readonly StatusEntry[] = [conflictEntry("a.ts")];
      const screen: Screen = Screen.render({
        "git.status": () => statusOf(entries, `f${entries.length}`, operation).toJson(), "git.conflict": both.toJson(), "git.predict": new Error("Not read."),
        "git.resolveConflict": () => {
          entries = [];
          return null;
        }, "git.skipOperation": null
      });
      await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".take-ours")));
      const conflicted: readonly unknown[] = [screen.texts(".continue").length, screen.texts(".skip").length];

      screen.find<HTMLButtonElement>(".take-ours").click();
      await screen.untilAsync(() => screen.texts(".group").includes("Resolved 1"));
      const text: string = screen.texts(".operation-text").join();

      expect([conflicted, screen.texts(".continue").length, labelOf(screen.find(".skip")), text.slice(text.indexOf("·"))])
        .toEqual([[1, 0], 0, "Skip this commit", "· Nothing is in conflict, and nothing is left to commit. Skip this commit, or stage a change."]);
      expect(screen.texts(".quiet")).toEqual(["Every conflict is resolved."]);
      screen.find<HTMLButtonElement>(".skip").click();
      await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.skipOperation").length === 1);
      expect(screen.requested("git.skipOperation")).toEqual([{ folder: GitFixtures.folder, basedOn: "f0" }]);

      entries = [GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)];
      await screen.state.refreshAsync();
      await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".continue")));

      expect([screen.find<HTMLButtonElement>(".continue").disabled, screen.texts(".skip").length]).toEqual([false, 0]);
      expect(screen.texts(".operation-text").join()).toContain("1 of 1 file resolved");
    });

  it.each([OperationKind.Merge, OperationKind.Rebase])("keeps the commit of a %s with nothing staged, as Git goes on with it", async kind => {
    const screen: Screen = Screen.render({ "git.status": statusOf([], "f1", new GitOperation(kind, "ab".repeat(20), "Draw lanes")).toJson() });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".continue")));

    expect([screen.find<HTMLButtonElement>(".continue").disabled, screen.texts(".skip").length, screen.texts(".quiet")])
      .toEqual([false, 0, ["Every conflict is resolved. Commit to finish."]]);
  });

  it("names the operation's target as this branch only while HEAD is detached", async () => {
    const screen: Screen = Screen.render({
      "git.status": GitFixtures.status([conflictEntry("c.ts")], null, { operation: merge, fingerprint: "f1", branch: null }).toJson(),
      "git.conflict": bothC.toJson()
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".operation-text")));

    expect(screen.texts(".operation-text")).toEqual(["Merging feature into this branch · 0 of 1 file resolved"]);
  });

  it("lists the files the operation conflicted on that are out of conflict now as Resolved, as after a restart or a resolution outside the screen, reading them once per operation", async () => {
    let reads = 0;
    const screen: Screen = Screen.render({
      "git.status": () => statusOf([conflictEntry("c.ts"), GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified),
        GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified), GitFixtures.entry("d.ts", FileState.Deleted, FileState.Unmodified)], `f${++reads}`).toJson(),
      "git.conflict": bothC.toJson(),
      "git.predict": new GitPrediction(PredictionOutcome.Conflicts, ["a.ts", "c.ts", "d.ts"]).toJson()
    });
    await screen.untilAsync(() => screen.texts(".group").includes("Resolved 2"));
    await screen.state.refreshAsync();

    expect(screen.texts(".group")).toEqual(["Conflicts 1", "Resolved 2", "Merged cleanly 1"]);
    expect([screen.texts(".file.resolved .name"), screen.texts(".file.resolved .note")]).toEqual([["a.ts", "d.ts"], ["", ""]]);
    expect(screen.texts(".operation-text")).toEqual(["Merging feature into main · 2 of 3 files resolved"]);
    expect([reads > 1, screen.requested("git.predict")]).toEqual([true, [{ folder: GitFixtures.folder, id: mergeHead, action: "Merge" }]]);
  });

  it("reads no first conflicts for a rebase or a head that isn't a commit id, keeps only the newest operation's answer, and keeps to the screen's own resolutions when the read fails", async () => {
    const pick: GitOperation = new GitOperation(OperationKind.CherryPick, "ab".repeat(20), "Draw lanes");
    const revert: GitOperation = new GitOperation(OperationKind.Revert, "cd".repeat(20), "Revert \"Draw lanes\"");
    const operations: readonly GitOperation[] = [new GitOperation(OperationKind.Rebase, "feature", null), new GitOperation(OperationKind.Merge, null, null), merge, pick, revert,
      new GitOperation(OperationKind.Rebase, "main", null)];
    let step = 0;
    const screen: Screen = Screen.render({
      "git.status": () => statusOf([conflictEntry("c.ts"), GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], `f${step}`, operations[step] ?? null).toJson(),
      "git.conflict": bothC.toJson()
    }, GitFixtures.folder, ["git.predict"]);
    await screen.untilAsync(() => screen.texts(".group").includes("Conflicts 1"));
    const nextAsync = async (): Promise<void> => {
      const shown: string = screen.texts(".operation-text").join();
      step++;
      await screen.state.refreshAsync();
      await screen.untilAsync(() => screen.texts(".operation-text").join() !== shown);
    };
    await nextAsync();
    await nextAsync();
    await nextAsync();
    const stale: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.predict");
    await screen.held.answerAsync("git.predict", new GitPrediction(PredictionOutcome.Conflicts, ["c.ts", "e.ts"]).toJson());
    await screen.untilAsync(() => screen.texts(".group").includes("Resolved 1"));
    const picked: readonly string[] = screen.texts(".file.resolved .name");
    stale(new GitPrediction(PredictionOutcome.Conflicts, ["a.ts", "c.ts"]).toJson());
    await screen.state.refreshAsync();
    const afterStale: readonly string[] = screen.texts(".file.resolved .name");
    await nextAsync();
    await screen.held.answerAsync("git.predict", new Error("git merge-tree failed."));
    await screen.state.refreshAsync();
    const failed: readonly string[] = screen.texts(".group");
    GitResolving.record(GitFixtures.folder, "a.ts", GitResolvedBy.Ours);
    await nextAsync();

    expect([picked, afterStale, failed]).toEqual([["e.ts"], ["e.ts"], ["Conflicts 1", "Merged cleanly 1"]]);
    expect([screen.texts(".group"), screen.texts(".file.resolved .name"), screen.texts(".file.resolved .note")]).toEqual([["Conflicts 1", "Resolved 1"], ["a.ts"], ["ours"]]);
    expect(screen.requested("git.predict").map(t => JSON.stringify(t))).toEqual([
      { folder: GitFixtures.folder, id: mergeHead, action: "Merge" }, { folder: GitFixtures.folder, id: "ab".repeat(20), action: "CherryPick" },
      { folder: GitFixtures.folder, id: "cd".repeat(20), action: "Revert" }
    ].map(t => JSON.stringify(t)));
  });

  it("holds Mark resolved while the merge editor has a conflict left, then resolves the file with the editor's text", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(), "git.conflict": marked.toJson(), "git.resolveConflict": null
    });
    await Wait.until(() => (screen.editor()?.unresolvedCount() ?? 0) > 0);
    const held: boolean = screen.find<HTMLButtonElement>(".mark-resolved").disabled;

    screen.editor()?.acceptAll(ConflictChoice.Theirs);
    await Wait.until(() => !screen.find<HTMLButtonElement>(".mark-resolved").disabled);
    const text: string | null = screen.editor()?.result() ?? null;
    screen.find<HTMLButtonElement>(".mark-resolved").click();
    await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.resolveConflict").length === 1);

    expect([held, text]).toEqual([true, "theirs\n"]);
    expect(screen.requested("git.resolveConflict")).toEqual([{ folder: GitFixtures.folder, path: "a.ts", resolution: ConflictResolution.Text, text, basedOn: "f1" }]);
  });

  it.each([["Mark resolved", ".mark-resolved", ConflictResolution.Text], ["Take all ours", ".take-ours", ConflictResolution.Ours]] as const)(
    "bases %s on the status the shown file was read under, while a newer status's read of it is still coming, reads it again once refused, and then bases it on the newer one", async (_, button, resolution) => {
      let fingerprint: string = "f1";
      const screen: Screen = Screen.render({ "git.status": () => statusOf([conflictEntry("a.ts")], fingerprint).toJson(), "git.resolveConflict": GitFixtures.failure(FailureCode.Stale) },
        GitFixtures.folder, ["git.conflict"]);
      await screen.held.answerAsync("git.conflict", marked.toJson());
      await Wait.until(() => (screen.editor()?.unresolvedCount() ?? 0) > 0);
      const pressAsync = async (count: number): Promise<void> => {
        screen.editor()?.acceptAll(ConflictChoice.Theirs);
        await Wait.until(() => !screen.find<HTMLButtonElement>(button).disabled);
        screen.find<HTMLButtonElement>(button).click();
        await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.resolveConflict").length === count);
      };

      fingerprint = "f2";
      await screen.state.refreshAsync();
      await Wait.until(() => screen.requested("git.conflict").length === 2);
      await pressAsync(1);
      await Wait.until(() => screen.requested("git.conflict").length === 3);
      const newer: GitConflict = new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", twice, "main", "feature", null, null, false, false);
      await screen.held.answerAsync("git.conflict", newer.toJson());
      await screen.held.answerAsync("git.conflict", newer.toJson());
      await Wait.until(() => screen.editor()?.unresolvedCount() === 2);
      await pressAsync(2);

      expect(screen.requested("git.resolveConflict")).toEqual([
        expect.objectContaining({ path: "a.ts", resolution, basedOn: "f1" }), expect.objectContaining({ path: "a.ts", resolution, basedOn: "f2" })]);
    });

  it.each([
    ["both sides of every conflict, in either order", "both", [ConflictChoice.BothOursFirst, ConflictChoice.BothTheirsFirst]],
    ["both sides of one conflict and theirs of the other", "edited", [ConflictChoice.BothOursFirst, ConflictChoice.Theirs]]
  ] as const)("notes a file resolved in the merge editor with %s as %s, writing the editor's text either way", async (_, note, choices) => {
    let status: GitStatus = statusOf([conflictEntry("a.ts")], "f1");
    const screen: Screen = Screen.render({
      "git.status": () => status.toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", twice, "main", "feature", null, null, false, false).toJson(),
      "git.resolveConflict": () => {
        status = statusOf([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], "f2");
        return null;
      }
    });
    await Wait.until(() => screen.editor()?.unresolvedCount() === 2);

    choices.forEach((choice, index) => screen.editor()?.accept(index, choice));
    await Wait.until(() => !screen.find<HTMLButtonElement>(".mark-resolved").disabled);
    screen.find<HTMLButtonElement>(".mark-resolved").click();
    await screen.untilAsync(() => screen.texts(".file.resolved .note").length === 1);

    expect(screen.requested("git.resolveConflict")).toEqual([expect.objectContaining({ path: "a.ts", resolution: ConflictResolution.Text })]);
    expect([screen.texts(".file.resolved .name"), screen.texts(".file.resolved .note")]).toEqual([["a.ts"], [note]]);
  });

  it("holds Mark resolved when the file's conflict markers can't be read, and keeps the whole-file choices in a row of the frame's own", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", "<<<<<<< ours\nours\n", "main", "feature", null, null, false, false).toJson()
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".nol-merge-editor-failure")));

    expect([screen.texts(".nol-merge-editor-failure").length, screen.find<HTMLButtonElement>(".mark-resolved").disabled, screen.texts(".progress")]).toEqual([1, true, []]);
    expect([screen.texts(".merge-actions .take-ours"), screen.texts(".merge-actions .take-theirs"), screen.element.querySelectorAll(".pane-head").length])
      .toEqual([["Take all ours"], ["Take all theirs"], 0]);
    expect(screen.find(".merge-actions").getBoundingClientRect().bottom).toBeLessThanOrEqual(screen.find(".nol-merge-editor-failure").getBoundingClientRect().top);
  });

  it("heads Ours, Theirs and the result in the merge editor's cards with each side's short id once, moves between conflicts with Previous and Next, and notes each conflict's state", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Rebase, "b\n", "ours\n", "theirs\n", twice, "onto main", "your commit c4d2e17",
        `3b9f001${"0".repeat(33)}`, `c4d2e17${"0".repeat(33)}`, false, false).toJson()
    });
    const note = (): readonly string[] => screen.texts(".result .label");
    const title = (): string | undefined => screen.texts(".detail-title")[0];
    await Wait.until(() => screen.texts(".progress").length > 0);
    const heads: readonly (readonly string[])[] = [".nol-merge-editor-side:first-child", ".nol-merge-editor-side:last-child", ".nol-merge-editor-output"]
      .map(card => screen.texts(`${card} > .pane-head .strong, ${card} > .pane-head .label`));
    const before: readonly string[] = note();

    screen.find<HTMLButtonElement>(".next").click();
    await screen.untilAsync(() => !Object.isUndefined(title()));
    const first: string | undefined = title();
    screen.find<HTMLButtonElement>(".next").click();
    await screen.untilAsync(() => title() !== first);
    const second: string | undefined = title();
    screen.find<HTMLButtonElement>(".previous").click();
    await screen.untilAsync(() => title() !== second);
    const back: string | undefined = title();
    screen.editor()?.accept(0, ConflictChoice.Ours);
    await screen.untilAsync(() => note()[0] !== before[0]);

    expect(heads).toEqual([["Ours", "onto main · 3b9f001"], ["Theirs", "your commit c4d2e17"], ["Result", "editable · conflict 1 open, conflict 2 open"]]);
    expect([screen.element.querySelector(".nol-merge-editor-bar"), screen.element.querySelector(".merge-actions")]).toEqual([null, null]);
    expect([before, first, second, back, note()])
      .toEqual([["editable · conflict 1 open, conflict 2 open"], "Conflict 1 of 2", "Conflict 2 of 2", "Conflict 1 of 2", ["editable · conflict 1 resolved, conflict 2 open"]]);
  });

  it("shows the base between Ours and Theirs under its own head while Show base is pressed, and hides it again", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", twice, "main", "feature", null, null, false, false).toJson()
    });
    await Wait.until(() => screen.texts(".progress").length > 0);
    const show: HTMLButtonElement = screen.find<HTMLButtonElement>(".show-base");
    const before: readonly (string | null)[] = [show.getAttribute("aria-pressed"), show.textContent.trim(), screen.element.querySelector(".nol-merge-editor-base")?.tagName ?? null];

    show.click();
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".nol-merge-editor-base > .pane-head")));
    const shown: readonly (readonly string[] | string | null)[] = [show.getAttribute("aria-pressed"), screen.texts(".nol-merge-editor-base > .pane-head .strong, .nol-merge-editor-base > .pane-head .label"),
      [...screen.element.querySelectorAll(".nol-merge-editor-side")].map(t => t.querySelector(".pane-head .strong")?.textContent ?? "").join()];
    show.click();
    await screen.untilAsync(() => Object.isNull(screen.element.querySelector(".nol-merge-editor-base")));

    expect([before, shown, show.getAttribute("aria-pressed")]).toEqual([["false", "Show base", null], ["true", ["Base", "where both sides started"], "Ours,Base,Theirs"], "false"]);
  });

  it("counts the open file's resolved conflicts on its row as the merge editor resolves them, and no other file's", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts"), conflictEntry("b.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", twice, "main", "feature", null, null, false, false).toJson()
    });
    await Wait.until(() => screen.texts(".progress").length > 0);
    const before: readonly string[] = screen.texts(".file .progress");

    screen.editor()?.accept(0, ConflictChoice.Theirs);
    await Wait.until(() => screen.texts(".progress")[0] === "1 of 2");

    expect([before, screen.texts(".file.selected .progress"), screen.texts(".file:not(.selected) .progress")]).toEqual([["0 of 2"], ["1 of 2"], []]);
  });

  it("heads the detail panel with the active conflict, its base, and its lines in the result, which hold the base until a side is taken, and with nothing before one is active", async () => {
    const based: string = "<<<<<<< main\nours 1\n||||||| base\nbase 1a\nbase 1b\n=======\ntheirs 1\n>>>>>>> feature\nkept\n"
      + "<<<<<<< main\nours 2\n||||||| base\nbase 2\n=======\ntheirs 2a\ntheirs 2b\n>>>>>>> feature\n";
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", based, "main", "feature", null, null, false, false).toJson()
    });
    // The editor keeps the last base's lines in an inert picture until the next one's are colored.
    const head = (): readonly string[] => [...screen.texts(".detail-title"), ...screen.texts(".detail-lines"),
      ...screen.all(".base-text").map(t => [...t.querySelectorAll(".nol-code-editor-scroller:not([inert]) .nol-code-editor-line")]
        .map(u => u.textContent).join(" "))];
    await Wait.until(() => screen.texts(".progress").length > 0);
    const before: readonly string[] = head();

    screen.editor()?.nextConflict();
    await screen.untilAsync(() => head().length > 0);
    const first: readonly string[] = head();
    screen.editor()?.nextConflict();
    await screen.untilAsync(() => head()[0] !== first[0]);
    const second: readonly string[] = head();
    screen.editor()?.accept(1, ConflictChoice.Theirs);
    await screen.untilAsync(() => head()[1] !== second[1]);

    expect([before, first, second, head()]).toEqual([
      [], ["Conflict 1 of 2", "lines 1 to 2", "base 1a base 1b"], ["Conflict 2 of 2", "line 4", "base 2"], ["Conflict 2 of 2", "lines 4 to 5", "base 2"]
    ]);
  });

  it("notes a conflict with no base, as when both sides added the file", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts", ConflictKind.BothAdded)], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothAdded, OperationKind.Merge, null, "ours\n", "theirs\n",
        "<<<<<<< main\nours\n=======\ntheirs\n>>>>>>> feature\n", "main", "feature", null, null, false, false).toJson()
    });
    await Wait.until(() => screen.texts(".progress").length > 0);

    screen.editor()?.nextConflict();
    await screen.untilAsync(() => screen.texts(".base-note").length > 0);

    expect([screen.texts(".base-note"), screen.all(".base-text")]).toEqual([["No base: both sides added this text."], []]);
  });

  it("leaves the detail out of the document, the merge taking the width to 0.25rem from its"
    + " right, and shows it in the Conflict view with the content padding inside", async () => {
    AppearanceFixture.apply(DefaultTheme.theme);
    onTestFinished(() => AppearanceFixture.reset());
    const rem = (pixels: number): number => pixels / Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(), "git.conflict": marked.toJson() });
    screen.element.style.height = "30rem";
    screen.element.style.width = "70rem";
    await screen.untilAsync(() => screen.texts(".markers .check-text").length > 0);
    const host: DOMRect = screen.element.getBoundingClientRect();
    const sides: DOMRect = screen.find(".sides").getBoundingClientRect();
    const view: HTMLElement = screen.viewElement;
    const detail: DOMRect = view.querySelector(".detail")?.getBoundingClientRect() ?? host;
    const title: DOMRect = view.querySelector(".checklist-title")?.getBoundingClientRect() ?? host;

    expect([screen.element.querySelectorAll("aside, .detail, .checklist, .detail-note").length, rem(host.right - sides.right)]).toEqual([0, 0.25]);
    expect([rem(title.left - detail.left), rem(title.top - detail.top), view.querySelector(".detail-note")?.textContent?.trim()])
      .toEqual([RightEdge.contentInset(), 0.75, "Resolutions are remembered (rerere), so the same conflict resolves itself the next time it comes up."]);
  });

  it("opens the Conflict view once, through openView only, when the document in front shows a file, and leaves it to the person after", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts"), conflictEntry("c.ts")], "f1").toJson(),
      "git.conflict": () => (screen.requested("git.conflict").length > 1 ? bothC : marked).toJson()
    });
    await screen.untilAsync(() => screen.texts(".markers .check-text").length > 0);
    screen.find<HTMLButtonElement>(".file.conflicted:nth-of-type(2)").click();
    await Wait.until(() => screen.requested("git.conflict").length > 1);

    expect([screen.context.callsOf("openView"), screen.context.callsOf("showView")]).toEqual([[["git.conflictDetail", "selected", "Conflict"]], []]);
  });

  it("follows the conflicts document in front, keeps its conflict while a document of another kind is, and empties once it closes or shows no file", async () => {
    const active: WritableSignal<boolean> = signal(true);
    let status: GitStatus = statusOf([conflictEntry("a.ts")], "f1");
    const screen: Screen = Screen.render({ "git.status": () => status.toJson(), "git.conflict": marked.toJson() }, GitFixtures.folder, [], active);
    const empty = (): readonly string[] => screen.texts(".empty-view");
    await screen.untilAsync(() => screen.texts(".markers .check-text").length > 0);
    const front: readonly string[] = [...empty(), ...screen.texts(".markers .check-text")];

    active.set(false);
    screen.view.detectChanges();
    const behind: readonly string[] = [...empty(), ...screen.texts(".markers .check-text")];
    active.set(true);
    status = statusOf([], "f2");
    await screen.state.refreshAsync();
    await screen.untilAsync(() => empty().length > 0);
    const noFile: readonly string[] = empty();
    status = statusOf([conflictEntry("a.ts")], "f3");
    await screen.state.refreshAsync();
    await screen.untilAsync(() => empty().length === 0);
    const again: readonly string[] = [...empty(), ...screen.texts(".checklist-title")];
    screen.fixture.destroy();
    screen.view.detectChanges();

    expect([front, behind, noFile, again, empty()]).toEqual([
      ["No conflict markers left in resolved files"], ["No conflict markers left in resolved files"],
      ["Open the conflicts of a merge or rebase to see the conflict here."], ["Before you commit"],
      ["Open the conflicts of a merge or rebase to see the conflict here."]
    ]);
  });

  it("checks before the commit that no file out of conflict keeps a conflict marker, leaving the files in conflict out", async () => {
    let leftover: readonly string[] = ["a.ts", "x.ts", "y.ts"];
    let reads = 0;
    const screen: Screen = Screen.render({
      "git.status": () => statusOf([conflictEntry("a.ts")], `f${++reads}`).toJson(), "git.conflict": marked.toJson(), "git.markerCheck": () => new GitMarkerCheck(leftover).toJson()
    });
    await screen.untilAsync(() => screen.texts(".markers .check-text").length > 0);
    const before: readonly string[] = screen.texts(".markers .check-text");

    leftover = ["a.ts"];
    await screen.state.refreshAsync();
    await screen.untilAsync(() => screen.texts(".markers .check-text")[0] !== before[0]);

    expect([screen.texts(".checklist-title"), before, screen.texts(".markers .check-text")]).toEqual([
      ["Before you commit"], ["Conflict markers left in x.ts and y.ts"], ["No conflict markers left in resolved files"]
    ]);
    expect(screen.requested("git.markerCheck")[0]).toEqual({ folder: GitFixtures.folder });
  });

  it("shows why the marker check failed, and keeps only the newest check's answer", async () => {
    let reads = 0;
    const screen: Screen = Screen.render({
      "git.status": () => statusOf([conflictEntry("a.ts")], `f${++reads}`).toJson(), "git.conflict": marked.toJson()
    }, GitFixtures.folder, ["git.markerCheck"]);
    const failure: Error = GitFixtures.failure(FailureCode.Git, null, "Git couldn't check.", null, "c1");
    const first: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.markerCheck");
    void screen.state.refreshAsync();
    const second: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.markerCheck");
    first(failure);
    second(new GitMarkerCheck(["x.ts"]).toJson());
    await screen.untilAsync(() => screen.texts(".markers .check-text").length > 0);
    const shown: readonly string[] = screen.texts(".markers .check-text");

    void screen.state.refreshAsync();
    const third: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.markerCheck");
    void screen.state.refreshAsync();
    const fourth: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.markerCheck");
    third(new GitMarkerCheck([]).toJson());
    fourth(failure);
    await screen.untilAsync(() => screen.texts(".markers .check-text")[0] !== shown[0]);

    expect([shown, screen.texts(".markers .check-text"), screen.texts(".markers .show-details")]).toEqual([["Conflict markers left in x.ts"], ["The check for conflict markers failed: Git couldn't check."], ["Show details"]]);
  });

  it("lists the first two files merged cleanly with a row that shows the rest", async () => {
    const clean: readonly StatusEntry[] = ["d.ts", "e.ts", "f.ts", "g.ts"].map(t => GitFixtures.entry(t, FileState.Modified, FileState.Unmodified));
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts"), ...clean], "f1").toJson(), "git.conflict": marked.toJson() });
    await Wait.until(() => screen.texts(".file.more").length > 0);
    const first: readonly string[] = [...screen.texts(".file.clean .name"), ...screen.texts(".file.more .name")];

    await KitIcon.expectNeutralAsync(document, ".file.more .file-icon", ".file.clean .file-icon");
    screen.find<HTMLButtonElement>(".file.more").click();
    await screen.untilAsync(() => screen.texts(".file.more").length === 0);

    expect([screen.texts(".group").at(-1), first, screen.texts(".file.clean .name"), screen.texts(".file.more")])
      .toEqual(["Merged cleanly 4", ["d.ts", "e.ts", "2 more"], ["d.ts", "e.ts", "f.ts", "g.ts"], []]);
  });

  it("offers a deleted side's file only whole: the other side or the deletion, with no take for the deleted side, and heads a side with no commit by its name alone", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts", ConflictKind.DeletedByThem)], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.DeletedByThem, OperationKind.Merge, "b\n", "ours\n", null, null, "main", "feature", `3b9f001${"0".repeat(33)}`, null, false,
        false).toJson(),
      "git.resolveConflict": null
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".delete")));

    expect([screen.texts(".pane.ours .pane-head .label"), screen.texts(".pane.theirs .pane-head .label")]).toEqual([["main · 3b9f001"], ["feature"]]);

    expect([!Object.isNull(screen.element.querySelector(".take-ours")), screen.element.querySelector(".take-theirs")]).toEqual([true, null]);
    expect(screen.texts(".theirs .pane-note")).toEqual(["This side deleted the file."]);
    screen.find<HTMLButtonElement>(".delete").click();
    await GitFixtures.untilAsync(() => !screen.state.busy() && screen.requested("git.resolveConflict").length === 1);

    expect(screen.requested("git.resolveConflict")).toEqual([{ folder: GitFixtures.folder, path: "a.ts", resolution: ConflictResolution.Delete, text: null, basedOn: "f1" }]);
  });

  it("notes a binary file and a recorded resolution Git reused", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.png"), conflictEntry("b.ts")], "f1").toJson(),
      "git.conflict": () => new GitConflict("a.png", ConflictKind.BothModified, OperationKind.Merge, null, null, null, null, "main", "feature", null, null, true, false).toJson()
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".note-line")));

    expect(screen.texts(".note-line")).toEqual(["This file can't be shown as text. Choose one side's whole file."]);
    expect([screen.element.querySelector(".code"), !Object.isNull(screen.element.querySelector(".take-ours")), screen.element.querySelector(".delete")]).toEqual([null, true, null]);
  });

  it("notes a reused resolution beside the file's sides", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "o\n", "t\n", "r\n", "main", "feature", null, null, false, true).toJson()
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".note-line")));

    expect(screen.texts(".note-line")).toEqual(["Git reused a recorded resolution of this conflict. Check it before you keep it."]);
  });

  it("shows why a conflict couldn't be read, reads it again on its row's click, and keeps the resolution out of Resolved, posting Git's refusal as an error notification", async () => {
    let refuse: boolean = true;
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": () => refuse ? GitFixtures.failure(FailureCode.Git, null, "Git couldn't read the file.", null, "c1") : both.toJson(),
      "git.resolveConflict": GitFixtures.failure(FailureCode.Git, null, "Git refused the resolution.")
    });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".sides .failure")));

    expect(screen.texts(".sides .failure")).toEqual(["Git couldn't read the file.Show details"]);
    refuse = false;
    screen.find<HTMLButtonElement>(".file.conflicted").click();
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".take-ours")));
    const noticed: Promise<void> = GitFixtures.noticedAsync(screen.context, 1);
    screen.find<HTMLButtonElement>(".take-ours").click();
    await noticed;
    await GitFixtures.untilAsync(() => !screen.state.busy());
    await screen.fixture.whenStable();

    expect([screen.texts(":scope > .failure"), screen.texts(".group"), screen.context.callsOf("postNotificationAsync")])
      .toEqual([[], ["Conflicts 1"], [[GitFixtures.failedNotice("Resolve conflict", "Git refused the resolution.")]]]);
    expect(GitResolving.resolutionsOf(GitFixtures.folder).size).toBe(0);
  });

  it.each([
    ["Take all ours with a conflict still open", ".take-ours", [ConflictChoice.Theirs], true], ["Mark resolved with every conflict resolved", ".mark-resolved",
      [ConflictChoice.Theirs, ConflictChoice.Ours], false]
  ] as const)("keeps the text on the screen when the read after a refused %s fails, says why, and holds every choice until a read succeeds", async (_, button, taken, isOpen) => {
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(), "git.resolveConflict": GitFixtures.failure(FailureCode.Stale) },
      GitFixtures.folder, ["git.conflict"]);
    const conflict: GitConflict = new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours 1\nkept\nours 2\n", "theirs 1\nkept\ntheirs 2\n", twice,
      "main", "feature", null, null, false, false);
    const choices = (): readonly unknown[] =>
      [...[".take-ours", ".take-theirs", ".mark-resolved"].map(t => screen.find<HTMLButtonElement>(t).disabled), screen.takes(0).length, screen.takes(1).length];
    await screen.held.answerAsync("git.conflict", conflict.toJson());
    await Wait.until(() => screen.takes(0).length === 2 && screen.takes(1).length === 2);
    taken.forEach((choice, index) => screen.editor()?.accept(index, choice));
    await Wait.until(() => screen.editor()?.unresolvedCount() === 2 - taken.length && screen.find<HTMLButtonElement>(".mark-resolved").disabled === isOpen);
    await screen.fixture.whenStable();
    const [offered, chosen]: readonly unknown[] = [choices(), screen.editor()?.result()];

    screen.find<HTMLButtonElement>(button).click();
    await Wait.until(() => screen.requested("git.conflict").length === 2);
    await screen.held.answerAsync("git.conflict", GitFixtures.failure(FailureCode.Git, null, "Git couldn't read the file.", null, "c1"));
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".outdated")));
    const failed: readonly unknown[] = [screen.texts(".outdated > span"), screen.editor()?.result(), choices()];
    screen.find<HTMLButtonElement>(".read-again").click();
    await Wait.until(() => screen.requested("git.conflict").length === 3);
    const reading: readonly unknown[] = choices();
    await screen.held.answerAsync("git.conflict", conflict.toJson());
    await screen.untilAsync(() => Object.isNull(screen.element.querySelector(".outdated")));
    await Wait.until(() => JSON.stringify(choices()) === JSON.stringify(offered));

    expect([failed, reading]).toEqual([[["Git couldn't read the file.Show details"], chosen, [true, true, true, 0, 0]], [true, true, true, 0, 0]]);
    expect([choices(), choices().slice(0, 3), screen.editor()?.result()]).toEqual([offered, [false, false, isOpen], chosen]);
  });

  it.each([
    ["a closing marker", "one\n>>>>>>> feature\ntwo\n", 2], ["a base marker", "||||||| base\none\n", 1], ["a separator", "one\ntwo\n=======\n", 3]
  ])("holds Mark resolved while the result keeps %s without a conflict around it, naming its line, until it is one no more", async (_, text, line) => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", text, text, text, "main", "feature", null, null, false, false, undefined, true).toJson()
    });
    const note: string = `Line ${line} is still a conflict marker: remove it to mark the file resolved`;
    await Wait.until(() => screen.texts(".result .label").includes(note));
    const held: readonly unknown[] = [screen.editor()?.unresolvedCount(), screen.find<HTMLButtonElement>(".mark-resolved").disabled];

    screen.typeAt(line - 1, "x");
    await Wait.until(() => !screen.find<HTMLButtonElement>(".mark-resolved").disabled);

    expect([held, screen.texts(".result .label")]).toEqual([[0, true], ["editable"]]);
  });

  it("offers each side of a conflict changed by hand, a block that also stands elsewhere too, takes it at its own conflict, and says what the whole-file choices take", async () => {
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson(),
      "git.conflict": new GitConflict("a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "same\nkept\nsame\n", "same\nkept\ntheirs\n",
        "same\nkept\n<<<<<<< main\nsame\n=======\ntheirs\n>>>>>>> feature\n", "main", "feature", null, null, false, false, undefined, true).toJson()
    });
    await Wait.until(() => screen.takes(0).length === 1 && screen.takes(1).length === 1);

    screen.takes(0)[0]?.click();
    await Wait.until(() => screen.editor()?.unresolvedCount() === 0);

    expect(screen.editor()?.result()).toBe("same\nkept\nsame\n");
    expect(screen.texts(".note-line")).toEqual(
      ["This is the file as it is on disk now. Take all ours and Take all theirs replace all of it, including any changes you made."]);
  });

  it("shows the file picked last when an earlier pick's read answers after it, whether that read failed or not", async () => {
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts"), conflictEntry("b.ts")], "f1").toJson() }, GitFixtures.folder, ["git.conflict"]);
    const conflictOf = (path: string): JsonValue =>
      new GitConflict(path, ConflictKind.BothModified, OperationKind.Merge, "base", `ours ${path}`, "theirs", "merged", "main", "feature", null, null, false, false).toJson();
    const pickAsync = async (index: number, reads: number): Promise<void> => {
      screen.find<HTMLButtonElement>(`.file.conflicted:nth-of-type(${index + 1})`).click();
      await Wait.until(() => screen.requested("git.conflict").length === reads);
    };
    await Wait.until(() => screen.requested("git.conflict").length === 1);

    await pickAsync(1, 2);
    await screen.held.answerAsync("git.conflict", GitFixtures.failure(FailureCode.Git, null, "Git couldn't read a.ts."));
    await screen.held.answerAsync("git.conflict", conflictOf("b.ts"));
    await Wait.until(() => screen.sides().length > 0);
    const afterFailure: readonly (string | null)[] = [screen.sides()[0] ?? null, ...screen.texts(".sides .failure")];
    screen.find<HTMLButtonElement>(".file.selected").click();
    await pickAsync(0, 3);
    await pickAsync(1, 4);
    await screen.held.answerAsync("git.conflict", conflictOf("a.ts"));
    await screen.held.answerAsync("git.conflict", conflictOf("b.ts"));
    await GitFixtures.untilAsync(() => !screen.state.busy());
    await Wait.until(() => screen.sides().length > 0);

    expect(afterFailure).toEqual(["ours b.ts"]);
    expect([screen.sides()[0], screen.texts(".file.selected .name")]).toEqual(["ours b.ts", ["b.ts"]]);
    expect(screen.requested("git.conflict")).toEqual(["a.ts", "b.ts", "a.ts", "b.ts"].map(path => ({ folder: GitFixtures.folder, path })));
  });

  it("colors the open file's code by its language in the merge editor, its base and a one-sided file's ours, loads one tokenizer a language, and leaves a file no language fits plain",
    async () => {
      const created = vi.spyOn(TextMateHighlighter.prototype, "createAsync");
      onTestFinished(() => created.mockRestore());
      const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts"), conflictEntry("b.ts", ConflictKind.DeletedByThem), conflictEntry("c.cobol")], "f1").toJson() },
        GitFixtures.folder, ["git.conflict"]);
      const oursOf = (path: string): string => `const ours_${path.replace(".", "_")} = 1;\n`;
      const conflictOf = (path: string, kind: ConflictKind): JsonValue => kind === ConflictKind.DeletedByThem
        ? new GitConflict(path, kind, OperationKind.Merge, "const base = 0;\n", oursOf(path), null, null, "main", "feature", null, null, false, false).toJson()
        : new GitConflict(path, kind, OperationKind.Merge, "const base = 0;\n", oursOf(path), "const theirs = 2;\n",
          `<<<<<<< main\n${oursOf(path)}||||||| base\nconst base = 0;\n=======\nconst theirs = 2;\n>>>>>>> feature\n`, "main", "feature", null, null, false, false).toJson();
      const keywords = (selector: string): readonly string[] => screen.texts(`${selector} .nol-code-editor-token-keyword`);
      const openAsync = async (index: number, path: string, kind: ConflictKind = ConflictKind.BothModified): Promise<void> => {
        if (index > 0)
          screen.find<HTMLButtonElement>(`.file.conflicted:nth-of-type(${index + 1})`).click();
        await Wait.until(() => screen.requested("git.conflict").length === index + 1);
        await screen.held.answerAsync("git.conflict", conflictOf(path, kind));
        await screen.untilAsync(() => (screen.element.querySelector(".sides")?.textContent ?? "").includes(`ours_${path.replace(".", "_")}`));
      };

      await openAsync(0, "a.ts");
      screen.editor()?.nextConflict();
      await screen.untilAsync(() => keywords(".nol-merge-editor-result").length > 0 && keywords(".base-text").length > 0);
      const merged: readonly (readonly string[])[] = [keywords(".nol-merge-editor-side:first-child"), keywords(".base-text")];
      await openAsync(1, "b.ts", ConflictKind.DeletedByThem);
      await screen.untilAsync(() => keywords(".sides .code").length > 0);
      const oneSided: readonly string[] = keywords(".sides .code");
      await openAsync(2, "c.cobol");

      expect([merged, oneSided]).toEqual([[["const"], ["const"]], ["const"]]);
      expect([created.mock.calls.map(t => t[0].id), keywords(".sides").length, screen.texts(".nol-merge-editor-side:first-child .nol-code-editor-line").join(" ")])
        .toEqual([["typescript"], 0, expect.stringContaining("const ours_c_cobol")]);
    });

  it("reports a resolution, a continue, an abort or a skip that fails other than by Git's refusal", async () => {
    const handled: unknown[] = [];
    let entries: readonly StatusEntry[] = [conflictEntry("a.ts")];
    let operation: GitOperation = merge;
    const broken: Error = new Error("The channel closed.");
    const screen: Screen = Screen.render({
      "git.status": () => statusOf(entries, operation === merge ? "f1" : "f2", operation).toJson(), "git.conflict": both.toJson(), "git.resolveConflict": broken,
      "git.continueOperation": broken, "git.abortOperation": broken, "git.skipOperation": broken
    });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".take-ours")));

    screen.find<HTMLButtonElement>(".take-ours").click();
    await Wait.until(() => handled.length === 1);
    entries = [];
    await screen.state.refreshAsync();
    await screen.untilAsync(() => !screen.find<HTMLButtonElement>(".continue").disabled);
    screen.find<HTMLButtonElement>(".continue").click();
    await Wait.until(() => handled.length === 2);
    screen.find<HTMLButtonElement>(".abort").click();
    await Wait.until(() => handled.length === 3);
    operation = new GitOperation(OperationKind.CherryPick, "ab".repeat(20), "Draw lanes");
    await screen.state.refreshAsync();
    await screen.untilAsync(() => screen.element.querySelector<HTMLButtonElement>(".skip")?.disabled === false);
    screen.find<HTMLButtonElement>(".skip").click();
    await Wait.until(() => handled.length === 4);

    expect(handled).toEqual([broken, broken, broken, broken]);
    expect([GitResolving.resolutionsOf(GitFixtures.folder).size, screen.texts(":scope > .failure")]).toEqual([0, []]);
  });

  it("leads each file with its name and puts its folder after it, keeping the name whole in a narrow list, with the whole path as its title", async () => {
    const deep: string = "src/app/shared/forms/alt-ua/1/components/supplemental-disaster-declaration.component.html";
    const screen: Screen = Screen.render({
      "git.status": statusOf([conflictEntry(deep), GitFixtures.entry("top.ts", FileState.Modified, FileState.Unmodified)], "f1").toJson(),
      "git.conflict": new GitConflict(deep, ConflictKind.BothModified, OperationKind.Merge, "b\n", "o\n", "t\n", "m\n", "main", "feature", null, null, false, false).toJson()
    });
    await Wait.until(() => screen.sides().length > 0);
    const row: HTMLElement = screen.find(".file.conflicted");
    row.style.width = "26rem";
    const name: HTMLElement = screen.find(".file.conflicted .name");
    const folder: HTMLElement = screen.find(".file.conflicted .folder");

    expect([screen.texts(".file .name"), screen.texts(".file .folder"), row.title, screen.find(".file.clean").title])
      .toEqual([["supplemental-disaster-declaration.component.html", "top.ts"], ["src/app/shared/forms/alt-ua/1/components", ""], deep, "top.ts"]);
    expect([name.scrollWidth <= name.clientWidth + 1, name.getBoundingClientRect().right <= folder.getBoundingClientRect().left + 1,
      folder.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1]).toEqual([true, true, true]);

    row.style.width = "8rem";
    expect([folder.getBoundingClientRect().width, name.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1]).toEqual([0, true]);
  });

  it("says no operation is in progress, and forgets the folder's resolutions once it ends", async () => {
    GitResolving.record(GitFixtures.folder, "a.ts", GitResolvedBy.Ours);
    const screen: Screen = Screen.render({ "git.status": statusOf([], "f1", null).toJson() });
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".quiet")));

    expect(screen.texts(".quiet")).toEqual(["No merge, rebase, cherry-pick or revert is in progress, and no file is in conflict."]);
    expect(GitResolving.resolutionsOf(GitFixtures.folder).size).toBe(0);
  });

  it("offers nothing for a folder the Git panel doesn't follow while it's behind, and points the panel at its folder once it's the tab in front", async () => {
    const active: WritableSignal<boolean> = signal(false);
    const screen: Screen = Screen.render({ "git.status": statusOf([conflictEntry("a.ts")], "f1").toJson() }, "/work/other", [], active);
    await screen.untilAsync(() => !Object.isNull(screen.element.querySelector(".quiet")));

    expect([screen.texts(".quiet"), screen.element.querySelector("button"), screen.state.folder()])
      .toEqual([["Open this folder in the Git panel to resolve its conflicts."], null, GitFixtures.folder]);
    expect(screen.requested("git.conflict")).toEqual([]);

    active.set(true);
    await screen.untilAsync(() => Object.isNull(screen.element.querySelector(".quiet")));
    expect([screen.state.folder(), screen.texts(".quiet")]).toEqual(["/work/other", []]);

    const state: GitViewStateService = screen.state;
    screen.fixture.destroy();
    expect(state.folder()).toBe(GitFixtures.folder);
  });
});
