/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import type { DocumentDiff, LineChange } from "@noldova/code.editor.diff";
import { DiffEditorRegistries, DiffEditorSettings } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";
import { FailureCode, FileState, GitFileTexts, GitJournal, type JsonValue, StatusEntry } from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffWhitespace } from "../../../../src/app/services/git-diff-whitespace.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitDiffScreen } from "../../../fixtures/git-diff-screen.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRunner } from "../../../fixtures/git-held-runner.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent, staging, unstaging, reverting and discarding", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);
  const whole: Readonly<Record<string, unknown>> = {
    path: "src/a.ts", originalStart: 1, originalEnd: 2, modifiedStart: 1, modifiedEnd: 2, original: changed.original, modified: changed.modified
  };
  const edited: Readonly<Record<string, unknown>> = {
    path: "src/a.ts", originalStart: 0, originalEnd: 2, modifiedStart: 0, modifiedEnd: 2, original: changed.original, modified: "xone\n2\n"
  };

  const basedOn: (params: unknown) => unknown = params => params instanceof Object && "basedOn" in params ? params.basedOn : null;

  it("shows each change of the working tree with Stage this change and Revert this change in the working tree's action strip, and no bar in the code", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() });
    await Wait.until(() => screen.actions().length === 2);

    const panes: readonly Element[] = [...screen.element.querySelectorAll(".nol-diff-editor-pane")];
    expect([screen.actions(), panes.map(t => t.querySelectorAll(".nol-code-editor-strip-action").length), screen.element.querySelectorAll(".nol-code-editor-bar").length])
      .toEqual([["Stage this change", "Revert this change"], [0, 2], 0]);
  });

  it("shows each staged change with Unstage this change only", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, true);
    await Wait.until(() => screen.actions().length === 1);

    expect(screen.actions()).toEqual(["Unstage this change"]);
  });

  it("offers only Revert this change while the file changed on disk since the diff read it", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Stale) });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.until(() => screen.texts(".changed-text").length === 1);
    await Wait.until(() => screen.actions().length === 1);

    expect(screen.actions()).toEqual(["Revert this change"]);
  });

  const spaced: GitFileTexts = new GitFileTexts("src/a.ts", "a b\nc\nd\n", "a  b\n  c\nD\n", false, false);
  const indented: GitFileTexts = new GitFileTexts("src/a.ts", "a\nb\nc\n", "  a\nb\nC\n", false, false);
  const reworked: GitFileTexts = new GitFileTexts("src/a.ts", "const total = price * count;\nsend(total);\nlog(\"sent\");\nend();\n",
    "const rate = tax(country);\nconst total = price * count * rate;\nsend(total, country);\nlog(\"sent\");\nfinish();\n", false, false);
  it.each([false, true].flatMap(staged => [
    ["spaces inside a line, beside a line moved a level deeper", staged, spaced, false, 1, 1, 0],
    ["spaces at a line's start, once the diff shows them", staged, indented, true, 1, 1, 0],
    ["a reworked block whose lines are paired", staged, reworked, false, 2, 3, 2]
  ] as const))("sends exactly the shown change's lines, with both texts whole, for %s (staged: %s)", async (_case, staged, texts, showsWhitespace, originalEnd,
    modifiedEnd, anchors) => {
    const method: string = staged ? "git.unstageChange" : "git.stageChange";
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": texts.toJson(), [method]: null }, staged);
    TestBed.inject(DiffEditorRegistries).registries.settings.setUserValues({ [DiffEditorSettings.showWhitespaceChanges.id]: showsWhitespace });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    await screen.editor()?.diff().settledAsync();
    await screen.fixture.whenStable();
    await screen.pressAsync(staged ? "Unstage this change" : "Stage this change");
    await Wait.until(() => screen.requested(method).length === 1);

    const changes: readonly LineChange[] = [...screen.editor()?.diff().changes ?? []];
    expect([changes.length, changes[0]?.anchors.count()]).toEqual([2, anchors]);
    expect(screen.requested(method)).toEqual([expect.objectContaining({ originalStart: 0, originalEnd, modifiedStart: 0, modifiedEnd, original: texts.original,
      modified: texts.modified })]);
  });

  it("stages a change after Reload reads the file again, once its save was refused because the file changed on disk", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.fileTexts": changed.toJson(), "git.saveFile": GitFixtures.failure(FailureCode.Stale), "git.stageChange": null
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("a");
    await Wait.until(() => screen.texts(".changed-text").length === 1);
    screen.find(".reload").click();
    await Wait.until(() => screen.sides()[1] === changed.modified);
    await screen.pressAsync("Stage this change");
    await Wait.until(() => screen.requested("git.stageChange").length === 1);

    expect([screen.texts(".changed-text"), screen.requested("git.stageChange")]).toEqual([[], [expect.objectContaining(whole)]]);
  });

  it.each([[false, ["Stage this change", "Revert this change"]], [true, ["Unstage this change"]]] as const)(
    "offers no action on a change while the texts are compared again with another whitespace choice (staged: %s)", async (staged, offered) => {
      localStorage.removeItem("git.diffShowsWhitespace");
      onTestFinished(() => localStorage.removeItem("git.diffShowsWhitespace"));
      const runner: GitHeldRunner = new GitHeldRunner();
      TestBed.configureTestingModule({ providers: [{ provide: GitDiffDocumentComponent.diffRunner, useValue: runner }] });
      runner.releaseAll();
      const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "a\nb\nc\n", "A\n  b\nc\n", false, false).toJson() }, staged);
      await Wait.until(() => screen.actions().length === offered.length);
      const before: readonly string[] = screen.actions();
      runner.hold();

      TestBed.inject(GitDiffWhitespace).toggle();
      await Wait.until(() => screen.actions().length === 0);
      runner.releaseAll();
      await Wait.until(() => screen.actions().length === offered.length);

      expect([before, screen.actions()]).toEqual([offered, offered]);
    });

  it.each([[false, "Stage this change", "git.stageChange"], [true, "Unstage this change", "git.unstageChange"]] as const)(
    "takes no press on a change of the earlier comparison while the texts are compared again, and one on the new change (staged: %s)", async (staged, label, method) => {
      const runner: GitHeldRunner = new GitHeldRunner();
      TestBed.configureTestingModule({ providers: [{ provide: GitDiffDocumentComponent.diffRunner, useValue: runner }] });
      runner.releaseAll();
      const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "a\nb\nc\n", "A\n  b\nc\n", false, false).toJson(), [method]: null }, staged);
      await screen.untilEditorAsync();
      await Wait.until(() => !Object.isNull(screen.state.status()) && screen.actions().includes(label));
      const diff: DocumentDiff | undefined = screen.editor()?.diff();
      if (Object.isUndefined(diff))
        throw new Error("No diff is shown.");
      runner.hold();

      diff.showsWhitespaceChanges = true;
      screen.press(label);
      await Wait.until(() => screen.actions().length === 0);
      await Wait.drainedAsync();
      const early: number = screen.requested(method).length;
      runner.releaseAll();
      await screen.pressAsync(label);
      await Wait.until(() => screen.requested(method).length > 0);

      expect([early, screen.requested(method)]).toEqual([0, [expect.objectContaining({ originalStart: 0, originalEnd: 2, modifiedStart: 0, modifiedEnd: 2 })]]);
    });

  it("stages a change once its pending save lands, naming the lines it has on each side", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stageChange": null }, false, ["git.saveFile"]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.typeAndCompareAsync("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    await screen.pressAsync("Stage this change");
    await Wait.drainedAsync();
    const before: number = screen.requested("git.stageChange").length;
    save(null);
    await Wait.until(() => screen.requested("git.stageChange").length === 1);

    expect([before, screen.requested("git.diff"), screen.requested("git.stageChange")]).toEqual([0, [], [expect.objectContaining(edited)]]);
  });

  it("stages a change edited before the status reads only once that edit saves, based on the status read after the save", async () => {
    let disk: string = "f1";
    const stageChange: () => JsonValue | Error = () => basedOn(screen.requested("git.stageChange").at(-1)) === disk ? null
      : GitFixtures.failure(FailureCode.Stale);
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stageChange": stageChange }, false, ["git.status", "git.saveFile"]);
    const status: () => JsonValue = () => GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: disk }).toJson();
    await screen.untilEditorAsync();

    await screen.typeAndCompareAsync("x");
    await screen.pressAsync("Stage this change");
    await Wait.until(() => screen.requested("git.status").length === 2);
    await screen.held.answerAsync("git.status", status());
    await screen.held.answerAsync("git.status", status());
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    await Wait.drainedAsync();
    const before: number = screen.requested("git.stageChange").length;
    disk = "f2";
    save(null);
    await screen.held.answerAsync("git.status", status());
    await Wait.until(() => screen.requested("git.stageChange").length === 1);
    await screen.held.answerAsync("git.status", status());
    await Wait.drainedAsync();

    expect([before, screen.requested("git.saveFile"), screen.requested("git.stageChange"), screen.context.callsOf("postNotificationAsync")])
      .toEqual([0, [expect.objectContaining({ text: "xone\n2\n" })], [expect.objectContaining({ ...edited, basedOn: "f2" })], []]);
  });

  for (const method of ["git.stageChange", "git.stage"]) {
    it(`retries a failed save before ${method} and stages only after it succeeds`, async () => {
      const screen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), [method]: null }, false, ["git.saveFile"]);
      vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
      await screen.untilEditorAsync();
      await Wait.until(() => !Object.isNull(screen.state.status()));
      await screen.typeAndCompareAsync("x");
      await screen.held.answerAsync("git.saveFile", GitFixtures.failure(FailureCode.Refused));
      await Wait.until(() => screen.texts(".save-failure").length === 1);

      if (method === "git.stageChange")
        await screen.pressAsync("Stage this change");
      else
        screen.find(".stage-file").click();
      await Wait.drainedAsync();
      expect([screen.requested("git.saveFile").length, screen.requested(method)]).toEqual([2, []]);
      await screen.held.answerAsync("git.saveFile", null);
      await Wait.until(() => screen.requested(method).length === 1);

      expect(screen.texts(".save-failure")).toEqual([]);
    });
  }

  it("stages nothing when the change's save fails", async () => {
    const handled: unknown[] = [];
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stageChange": null }, false, ["git.saveFile"]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.typeAndCompareAsync("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    await screen.pressAsync("Stage this change");
    save(GitFixtures.failure(FailureCode.Refused, null, "The file can't be saved."));
    await Wait.until(() => handled.length === 1);
    await Wait.drainedAsync();

    expect(screen.requested("git.stageChange")).toEqual([]);
  });

  it("says why Stage was refused when the status moved before git staged the change", async () => {
    const moved: string = "The repository changed since the status the write is based on, so nothing ran. Read the status again.";
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stageChange": GitFixtures.failure(FailureCode.Stale, null, moved) });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.pressAsync("Stage this change");
    await Wait.until(() => screen.context.callsOf("postNotificationAsync").length === 1);

    expect(screen.context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Stage", moved)]]);
  });

  it("names a change's lines in the texts shown at the click, though the file is typed in while its save runs", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stageChange": null }, false, ["git.saveFile"]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.typeAndCompareAsync("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    await screen.pressAsync("Stage this change");
    screen.type("new\n");
    save(null);
    await screen.held.answerAsync("git.saveFile", null);
    await Wait.until(() => screen.requested("git.stageChange").length === 1);

    expect([screen.requested("git.saveFile").length, screen.requested("git.stageChange")]).toEqual([2, [expect.objectContaining(edited)]]);
  });

  it("shows the file as it is now once a change is refused because the file no longer holds it", async () => {
    const now: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "new\none\n2\n", false, false);
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.fileTexts": () => (screen.requested("git.stageChange").length === 0 ? changed : now).toJson(),
      "git.stageChange": GitFixtures.failure(FailureCode.Stale, null, "The file changed since it was read.")
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.pressAsync("Stage this change");
    await Wait.until(() => screen.sides()[1] === now.modified);

    expect(screen.requested("git.stageChange")).toEqual([expect.objectContaining(whole)]);
  });

  describe("once the view shows another repository", () => {
    const stageMoves = [["Stage this change", "git.stageChange"], ["Stage all changes in this file", "git.stage"]] as const;
    const unstageMoves = [["Unstage this change", "git.unstageChange"], ["Unstage all changes in this file", "git.unstage"]] as const;
    const project: string = GitFixtures.folder;
    const folderOf: (params: unknown) => unknown = params => params instanceof Object && "folder" in params ? params.folder : null;

    class Away {
      public readonly screen: GitDiffScreen;
      private readonly active: WritableSignal<boolean> = signal(true);
      private disk: string = "f1";
      private answered: number = 0;

      public constructor(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>, staged: boolean, held: readonly string[], statusFailure: Error | null = null) {
        this.screen = GitDiffScreen.render({
          "git.fileTexts": changed.toJson(), "git.saveFile": null, ...answers,
          "git.status": params => !Object.isNull(statusFailure) && !this.active() && folderOf(params) === project ? statusFailure : this.status(folderOf(params))
        }, staged, held, this.active);
      }

      public status(folder: unknown): JsonValue {
        return GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)], null,
          { fingerprint: folder === project ? this.disk : "other" }).toJson();
      }

      public async answerStatusAsync(): Promise<void> {
        const answer: (answer: JsonValue | Error) => void = await this.screen.held.nextAsync("git.status");
        answer(this.status(folderOf(this.screen.requested("git.status")[this.answered++])));
      }

      public async failStatusAsync(): Promise<void> {
        const answer: (answer: JsonValue | Error) => void = await this.screen.held.nextAsync("git.status");
        this.answered++;
        answer(GitFixtures.failure(FailureCode.Refused, null, "The folder can't be read."));
      }

      public comeBack(): void {
        this.active.set(true);
      }

      public changeDisk(): void {
        this.disk = "f2";
      }

      public leave(): void {
        onTestFinished(GitFolder.show("/other"));
        this.active.set(false);
      }

      public async leaveAsync(): Promise<void> {
        this.leave();
        await Wait.until(() => this.screen.state.folder() === "/other" && this.screen.state.status()?.fingerprint === "other");
      }

      public async readyAsync(): Promise<void> {
        await this.screen.untilEditorAsync();
        await Wait.until(() => !Object.isNull(this.screen.state.status()));
      }

      public async pressAsync(label: string): Promise<void> {
        if (label.includes("all changes"))
          this.screen.find(".stage-file").click();
        else
          await this.screen.pressAsync(label);
      }

      public writes(method: string): readonly unknown[] {
        return this.screen.requested(method).map(t => [folderOf(t), basedOn(t)]);
      }

      public notices(): readonly unknown[] {
        return this.screen.context.callsOf("postNotificationAsync").map(t => t[0]);
      }

      public shown(): readonly unknown[] {
        return [this.screen.state.folder(), this.screen.state.status()?.fingerprint, this.screen.requested("git.status").filter(t => folderOf(t) === "/other").length];
      }
    }

    it.each(stageMoves)("runs %s in the diff's own repository, based on its status after the save, when the view left while the save ran", async (label, method) => {
      const away: Away = new Away({ [method]: null }, false, ["git.saveFile"]);
      await away.readyAsync();
      await away.screen.typeAndCompareAsync("x");
      const save: (answer: JsonValue | Error) => void = await away.screen.held.nextAsync("git.saveFile");
      await away.pressAsync(label);
      await away.leaveAsync();
      const before: number = away.screen.requested(method).length;
      away.changeDisk();
      save(null);
      await Wait.until(() => away.screen.requested(method).length === 1);
      await Wait.until(() => !away.screen.state.busy());
      await Wait.drainedAsync();

      expect([before, away.writes(method), away.shown(), away.notices()]).toEqual([0, [[project, "f2"]], ["/other", "other", 1], []]);
    });

    it.each([...stageMoves.map(t => [...t, false] as const), ...unstageMoves.map(t => [...t, true] as const)])(
      "runs %s in the diff's own repository when the view had left before the click", async (label, method, staged) => {
        const away: Away = new Away({ [method]: null }, staged, []);
        await away.readyAsync();
        await away.leaveAsync();
        away.changeDisk();
        await away.pressAsync(label);
        await Wait.until(() => away.screen.requested(method).length === 1);
        await Wait.until(() => !away.screen.state.busy());
        await Wait.drainedAsync();

        expect([away.writes(method), away.shown(), away.notices()]).toEqual([[[project, "f2"]], ["/other", "other", 1], []]);
      });

    it.each([...stageMoves.map(t => [...t, false] as const), [...unstageMoves[0], true] as const])(
      "runs %s in the diff's own repository when the view left while the status was read for it", async (label, method, staged) => {
        const away: Away = new Away({ [method]: null }, staged, ["git.status"]);
        await away.screen.untilEditorAsync();
        await away.answerStatusAsync();
        await away.readyAsync();
        await away.pressAsync(label);
        await Wait.until(() => away.screen.requested("git.status").length === 2);
        away.leave();
        await Wait.until(() => away.screen.requested("git.status").length === 3);
        away.changeDisk();
        await away.answerStatusAsync();
        await away.answerStatusAsync();
        await away.answerStatusAsync();
        await Wait.until(() => away.screen.requested(method).length === 1);
        await Wait.until(() => !away.screen.state.busy());
        await Wait.drainedAsync();

        expect([away.writes(method), away.shown(), away.notices()]).toEqual([[[project, "f2"]], ["/other", "other", 1], []]);
      });

    it.each([...stageMoves.map(t => [...t, false, "Stage"] as const), ...unstageMoves.map(t => [...t, true, "Unstage"] as const)])(
      "names the repository in the notification when %s is refused after the view left while it ran", async (label, method, staged, title) => {
        const away: Away = new Away({}, staged, [method]);
        await away.readyAsync();
        await away.pressAsync(label);
        const write: (answer: JsonValue | Error) => void = await away.screen.held.nextAsync(method);
        await away.leaveAsync();
        write(GitFixtures.failure(FailureCode.Stale, null, "The repository changed."));
        await Wait.until(() => away.notices().length > 0);
        await Wait.until(() => !away.screen.state.busy());
        await Wait.drainedAsync();

        expect([away.writes(method), away.shown(), away.notices()])
          .toEqual([[[project, "f1"]], ["/other", "other", 1], [GitFixtures.failedNotice(Resources.formatRepositoryAction(title, project), "The repository changed.")]]);
      });

    it.each(stageMoves.flatMap(([label, method]) => [
      [label, method, FailureCode.Refused, Resources.formatSaveFailure("The disk is full.")] as const,
      [label, method, FailureCode.Stale, Resources.fileChangedElsewhereNote] as const
    ]))("stages nothing from %s (%s) when its save fails as %s after the view left, and says so", async (label, method, code, message) => {
      const away: Away = new Away({ [method]: null }, false, ["git.saveFile"]);
      vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(() => undefined);
      await away.readyAsync();
      await away.screen.typeAndCompareAsync("x");
      const save: (answer: JsonValue | Error) => void = await away.screen.held.nextAsync("git.saveFile");
      await away.pressAsync(label);
      await away.leaveAsync();
      save(GitFixtures.failure(code, null, "The disk is full."));
      await Wait.until(() => away.notices().length > 0);
      await Wait.drainedAsync();

      expect([away.writes(method), away.shown(), away.notices()])
        .toEqual([[], ["/other", "other", 1], [GitFixtures.failedNotice(Resources.formatRepositoryAction(label === "Stage this change" ? label : "Stage", project), message)]]);
    });

    it.each(stageMoves)("saves edits typed after the view left before %s", async (label, method) => {
      const away: Away = new Away({ [method]: null }, false, []);
      await away.readyAsync();
      await away.leaveAsync();
      await away.screen.typeAndCompareAsync("x");
      await away.pressAsync(label);
      await Wait.until(() => away.screen.requested(method).length === 1);
      await Wait.drainedAsync();

      expect([away.screen.requested("git.saveFile"), away.writes(method), away.shown(), away.notices()])
        .toEqual([[expect.objectContaining({ folder: project, text: "xone\n2\n", basedOn: "f1" })], [[project, "f1"]], ["/other", "other", 1], []]);
    });

    it.each(stageMoves)("neither saves nor stages from %s when the repository's status can't be read, and says so", async (label, method) => {
      const away: Away = new Away({ [method]: null }, false, [], GitFixtures.failure(FailureCode.Refused, null, "The folder can't be read."));
      await away.readyAsync();
      await away.leaveAsync();
      await away.screen.typeAndCompareAsync("x");
      await away.pressAsync(label);
      await Wait.until(() => away.notices().length > 0);
      await Wait.drainedAsync();

      expect([away.screen.requested("git.saveFile"), away.writes(method), away.notices()]).toEqual([[], [],
        [GitFixtures.failedNotice(Resources.formatRepositoryAction(label === "Stage this change" ? label : "Stage", project), "The folder can't be read.")]]);
    });

    it.each(stageMoves)("neither saves nor stages from %s once the diff is closed and its edits dropped while the repository's status is read", async (label, method) => {
      const away: Away = new Away({ [method]: null, "git.saveFile": null }, false, ["git.status"]);
      await away.screen.untilEditorAsync();
      await away.answerStatusAsync();
      await away.readyAsync();
      const state: GitViewStateService = away.screen.state;
      away.leave();
      await away.answerStatusAsync();
      await Wait.until(() => state.status()?.fingerprint === "other");
      await away.screen.typeAndCompareAsync("x");
      await away.pressAsync(label);
      await Wait.until(() => away.screen.requested("git.status").length === 3);
      away.screen.fixture.destroy();
      await away.answerStatusAsync();
      await Wait.drainedAsync();

      expect([away.screen.requested("git.status").length, away.screen.requested("git.saveFile"), away.writes(method), away.notices()]).toEqual([3, [], [], []]);
    });

    it.each([...stageMoves.map(t => [...t, false, t[0] === "Stage this change" ? t[0] : "Stage"] as const), ...unstageMoves.map(t => [...t, true, t[0] === "Unstage this change" ? t[0] : "Unstage"] as const)])(
      "says once that %s failed when the repository's status can't be read, also once the view came back", async (label, method, staged, title) => {
        const away: Away = new Away({ [method]: null }, staged, ["git.status"]);
        await away.screen.untilEditorAsync();
        await away.answerStatusAsync();
        await away.readyAsync();
        const state: GitViewStateService = away.screen.state;
        away.leave();
        await away.answerStatusAsync();
        await Wait.until(() => state.status()?.fingerprint === "other");
        await away.pressAsync(label);
        await Wait.until(() => away.screen.requested("git.status").length === 3);
        away.comeBack();
        await Wait.until(() => away.screen.requested("git.status").length === 4);
        await away.failStatusAsync();
        await away.answerStatusAsync();
        await Wait.until(() => state.status()?.fingerprint === "f1");
        await Wait.drainedAsync();

        expect([away.writes(method), away.notices()]).toEqual([[], [GitFixtures.failedNotice(Resources.formatRepositoryAction(title, project), "The folder can't be read.")]]);
      });

    it.each([["git.stage", false], ["git.unstage", true]] as const)("sends %s the file as it was at the click, though the diff shows a newer one by the write", async (method, staged) => {
      const newer: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "newer\n", false, false);
      let texts: GitFileTexts = changed;
      const away: Away = new Away({ [method]: null, "git.fileTexts": () => texts.toJson() }, staged, ["git.status"]);
      await away.screen.untilEditorAsync();
      await away.answerStatusAsync();
      await away.readyAsync();
      const state: GitViewStateService = away.screen.state;
      away.leave();
      await away.answerStatusAsync();
      await Wait.until(() => state.status()?.fingerprint === "other");
      await away.pressAsync("Stage all changes in this file");
      await Wait.until(() => away.screen.requested("git.status").length === 3);
      away.comeBack();
      await Wait.until(() => away.screen.requested("git.status").length === 4);
      const answerPrivate: (answer: JsonValue | Error) => void = await away.screen.held.nextAsync("git.status");
      texts = newer;
      away.changeDisk();
      (await away.screen.held.nextAsync("git.status"))(away.status(project));
      await Wait.until(() => away.screen.sides()[1] === newer.modified);
      answerPrivate(away.status(project));
      await Wait.until(() => away.screen.requested(method).length === 1);

      expect(away.screen.requested(method)).toEqual([expect.objectContaining({ shown: { text: changed.modified, missing: false } })]);
    });
  });

  const read: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false, undefined, null, null, "r1");

  it.each([["git.stage", false], ["git.unstage", true]] as const)("sends %s the file as the diff shows it and the repository it was read in", async (method, staged) => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": read.toJson(), [method]: null }, staged);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".stage-file").click();
    await Wait.until(() => screen.requested(method).length === 1);

    expect(screen.requested(method)).toEqual([expect.objectContaining({ paths: ["src/a.ts"], pathBytes: [""], repository: "r1", shown: { text: "one\n2\n", missing: false } })]);
  });

  it("names the repository the file was first read in with each later read, save and stage, and stages the file as it was just saved", async () => {
    // A read after a save answers what was saved, or the document would show the first text again and take the next edit with it.
    const onDisk = (): string => Object(screen.requested("git.saveFile").at(-1)).text ?? read.modified;
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.fileTexts": () => new GitFileTexts("src/a.ts", read.original, onDisk(), false, false, undefined, null, null, "r1").toJson(),
      "git.saveFile": null, "git.stageChange": null, "git.stage": null
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    await screen.typeAndCompareAsync("x");
    await screen.pressAsync("Stage this change");
    await Wait.until(() => screen.requested("git.stageChange").length === 1);
    await Wait.until(() => !screen.state.busy());
    await screen.typeAndCompareAsync("y");
    screen.find(".stage-file").click();
    await Wait.until(() => screen.requested("git.stage").length === 1);

    const named = expect.objectContaining({ repository: "r1" });
    expect([screen.requested("git.saveFile"), screen.requested("git.stageChange"), screen.requested("git.fileTexts").at(-1), screen.requested("git.stage")])
      .toEqual([[named, named], [named], named, [expect.objectContaining({ repository: "r1", shown: { text: Object(screen.requested("git.saveFile")[1]).text, missing: false } })]]);
  });

  it.each([
    ["a binary file", new GitFileTexts("src/a.ts", "", "", true, false), { missing: false }],
    ["a file gone from the working tree", new GitFileTexts("src/a.ts", "one\n", "", false, true), { text: "", missing: true }]
  ] as const)("stages %s whole as what it was shown as", async (_name, texts, shown) => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": texts.toJson(), "git.stage": null });
    await Wait.until(() => !Object.isNull(screen.state.status()) && !screen.find<HTMLButtonElement>(".stage-file").disabled);
    screen.find(".stage-file").click();
    await Wait.until(() => screen.requested("git.stage").length === 1);

    expect(screen.requested("git.stage")).toEqual([expect.objectContaining({ shown })]);
  });

  it("unstages a deletion as one and an empty file as one", async () => {
    for (const isGone of [true, false]) {
      const texts: GitFileTexts = new GitFileTexts("src/a.ts", "one\n", "", false, false, undefined, null, null, null, isGone);
      const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": texts.toJson(), "git.unstage": null }, true);
      await Wait.until(() => !Object.isNull(screen.state.status()) && !screen.find<HTMLButtonElement>(".stage-file").disabled);
      screen.find(".stage-file").click();
      await Wait.until(() => screen.requested("git.unstage").length === 1);

      expect(screen.requested("git.unstage")).toEqual([expect.objectContaining({ shown: { text: "", missing: isGone } })]);
    }
  });

  it.each([["git.stage", false], ["git.unstage", true]] as const)("sends no %s for a name that isn't UTF-8, which the diff can't read, and says why, but names the exact file beside one shown the same", async (method, staged) => {
    const entryOf = (bytes: string | undefined): StatusEntry => new StatusEntry("src/a.ts", bytes, null, undefined, staged ? FileState.Modified : FileState.Unmodified,
      staged ? FileState.Unmodified : FileState.Modified, null, null, null, null);
    const entries: StatusEntry[] = [entryOf("c3JjL2H/LnRz"), entryOf("c3JjL2H+LnRz")];
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.status": () => GitFixtures.status(entries).toJson(), [method]: null }, staged);
    const warnings = (): readonly unknown[] => screen.context.callsOf("postNotificationAsync").map(t => t[0]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".stage-file").click();
    await Wait.until(() => warnings().length === 1);
    const refused: readonly unknown[] = screen.requested(method);
    entries.push(entryOf(undefined));
    await screen.state.refreshAsync();
    screen.find(".stage-file").click();
    await Wait.until(() => screen.requested(method).length === 1);

    expect([refused, warnings()]).toEqual([[], [GitFixtures.warnedNotice(staged ? "Unstage" : "Stage", Resources.formatMoveInexact("src/a.ts", staged))]]);
    expect(screen.requested(method)).toEqual([expect.objectContaining({ paths: ["src/a.ts"], pathBytes: [""] })]);
  });

  it("says why a whole file isn't staged once it isn't as the diff showed it, and shows it as it is now", async () => {
    const now: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "now\n", false, false);
    const screen: GitDiffScreen = GitDiffScreen.render({
      "git.fileTexts": () => (screen.requested("git.stage").length === 0 ? changed : now).toJson(), "git.stage": GitFixtures.failure(FailureCode.Stale, null, "The file changed.")
    });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".stage-file").click();
    await Wait.until(() => screen.sides()[1] === now.modified);

    expect(screen.context.callsOf("postNotificationAsync").map(t => t[0])).toEqual([GitFixtures.failedNotice("Stage", "The file changed.")]);
  });

  it("stages nothing once the diff is closed and the edits typed during its save are dropped", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stage": null }, false, ["git.saveFile"]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.type("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    screen.find(".stage-file").click();
    screen.type("y");
    screen.fixture.destroy();
    save(null);
    await Wait.drainedAsync();

    expect([screen.requested("git.saveFile").length, screen.requested("git.stage")]).toEqual([1, []]);
  });

  it("offers only Stage this change for a file deleted from the working tree, which it can't write", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": new GitFileTexts("src/a.ts", "one\ntwo\n", "", false, true).toJson() });
    await Wait.until(() => screen.actions().length > 0);
    await Wait.drainedAsync();

    expect(screen.actions()).toEqual(["Stage this change"]);
  });

  it("unstages a staged change, naming the lines it has on each side", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.unstageChange": null }, true);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.pressAsync("Unstage this change");
    await Wait.until(() => screen.requested("git.unstageChange").length === 1);

    expect(screen.requested("git.unstageChange")).toEqual([expect.objectContaining(whole)]);
  });

  it("reverts a change in the working tree as one undo step and saves it, and undo brings the change back", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": null });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    await screen.pressAsync("Revert this change");
    await Wait.until(() => screen.requested("git.saveFile").length === 1);
    const reverted: unknown = screen.sides()[1];
    screen.editor()?.history().undo();
    await Wait.until(() => screen.requested("git.saveFile").length === 2);

    expect([reverted, screen.sides()[1], screen.requested("git.saveFile")])
      .toEqual([changed.original, changed.modified, [expect.objectContaining({ text: changed.original }), expect.objectContaining({ text: changed.modified })]]);
  });

  it("unstages a staged change from its strip button by the keyboard", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.unstageChange": null }, true);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()) && screen.actions().length === 1);

    screen.find(".nol-code-editor-strip-action").focus();
    await userEvent.keyboard("{Enter}");
    await Wait.until(() => screen.requested("git.unstageChange").length === 1);

    expect(screen.requested("git.unstageChange")).toEqual([expect.objectContaining(whole)]);
  });

  it("stages the whole file from Stage all changes in this file once its pending save lands", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.saveFile": null, "git.stage": null }, false, ["git.saveFile"]);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.type("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    screen.find(".stage-file").click();
    await Wait.drainedAsync();
    const beforeSave: number = screen.requested("git.stage").length;
    save(null);
    await Wait.until(() => screen.requested("git.stage").length === 1);

    expect([beforeSave, screen.requested("git.stage"), screen.find(".stage-file").getAttribute("aria-label")])
      .toEqual([0, [expect.objectContaining({ paths: ["src/a.ts"] })], "Stage all changes in this file"]);
  });

  it("unstages a staged file whole from Unstage all changes in this file", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.unstage": null }, true);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".stage-file").click();
    await Wait.until(() => screen.requested("git.unstage").length === 1);

    expect([screen.requested("git.unstage"), screen.find(".stage-file").getAttribute("aria-label")])
      .toEqual([[expect.objectContaining({ paths: ["src/a.ts"] })], "Unstage all changes in this file"]);
  });

  it("stages nothing from Stage all changes in this file when the pending save fails", async () => {
    const handled: unknown[] = [];
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.stage": null }, false, ["git.saveFile"]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));

    screen.type("x");
    const save: (answer: JsonValue | Error) => void = await screen.held.nextAsync("git.saveFile");
    screen.find(".stage-file").click();
    save(GitFixtures.failure(FailureCode.Refused, null, "The file can't be saved."));
    await Wait.until(() => handled.length === 1);
    await Wait.drainedAsync();

    expect(screen.requested("git.stage")).toEqual([]);
  });

  it("discards the file's changes from More actions only after asking", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.discard": null, "git.journal": new GitJournal([]).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const dialog = (): HTMLElement | null => document.querySelector("nol-git-discard-dialog");
    const askAsync = async (): Promise<string> => {
      screen.find(".more").click();
      await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=discard]")));
      document.querySelector<HTMLElement>("button[nol-menu-item][data-action=discard]")?.click();
      await Wait.until(() => (dialog()?.querySelector(".text")?.textContent ?? "") !== "");
      return dialog()?.querySelector(".text")?.textContent ?? "";
    };

    const asked: string = await askAsync();
    dialog()?.querySelector<HTMLElement>(".cancel")?.click();
    await Wait.until(() => Object.isNull(dialog()));
    await Wait.drainedAsync();
    const afterCancel: number = screen.requested("git.discard").length;
    await askAsync();
    dialog()?.querySelector<HTMLElement>(".discard")?.click();
    await Wait.until(() => screen.requested("git.discard").length === 1);

    expect([asked.includes("src/a.ts"), afterCancel, screen.requested("git.discard")]).toEqual([true, 0, [expect.objectContaining({ paths: ["src/a.ts"] })]]);
  });

  it("never discards by a path that isn't UTF-8: at once, or when such a file took the shown name while the question was open", async () => {
    const other: StatusEntry = new StatusEntry("src/a.ts", "c3JjL2H/LnRz", null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null);
    let shown: StatusEntry = other;
    let fingerprint: string = "f1";
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.journal": new GitJournal([]).toJson(), "git.discard": () => GitFixtures.failure(FailureCode.Stale),
      "git.status": () => GitFixtures.status([shown], null, { fingerprint }).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    const dialog = (): HTMLElement | null => document.querySelector("nol-git-discard-dialog");
    const pressAsync = async (): Promise<void> => {
      screen.find(".more").click();
      await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=discard]")));
      document.querySelector<HTMLElement>("button[nol-menu-item][data-action=discard]")?.click();
    };
    const warnings = (): readonly unknown[] => screen.context.callsOf("postNotificationAsync").map(t => t[0]);
    const moveAsync = async (entry: StatusEntry, next: string): Promise<void> => {
      shown = entry;
      fingerprint = next;
      await screen.state.refreshAsync();
    };

    await pressAsync();
    await Wait.until(() => warnings().length === 1);
    const atOnce: readonly unknown[] = [dialog(), screen.requested("git.discard")];
    await moveAsync(GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified), "f2");
    await pressAsync();
    await Wait.until(() => (dialog()?.querySelector(".text")?.textContent ?? "") !== "");
    await moveAsync(other, "f3");
    dialog()?.querySelector<HTMLElement>(".discard")?.click();
    await Wait.until(() => warnings().length === 2);

    const warned: unknown = GitFixtures.warnedNotice("Discard", Resources.formatDiscardInexact("src/a.ts"));
    expect([atOnce, warnings(), dialog()]).toEqual([[null, []], [warned, warned], null]);
    expect(screen.requested("git.discard").map(t => Object(t).basedOn)).toEqual(["f2"]);
  });

  it("refuses Discard with a warning once the Git view shows another repository", async () => {
    const active: WritableSignal<boolean> = signal(true);
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.discard": null }, false, [], active);
    await screen.untilEditorAsync();
    onTestFinished(GitFolder.show("/other"));
    active.set(false);
    await Wait.until(() => screen.state.folder() === "/other");
    screen.find(".more").click();
    await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=discard]")));
    document.querySelector<HTMLElement>("button[nol-menu-item][data-action=discard]")?.click();
    await Wait.until(() => screen.context.callsOf("postNotificationAsync").length > 0);

    expect([screen.requested("git.discard"), document.querySelector("nol-git-discard-dialog"), screen.context.callsOf("postNotificationAsync").map(t => t[0])])
      .toEqual([[], null, [GitFixtures.warnedNotice("Discard: project", Resources.formatAskLeft(GitFixtures.folder))]]);
  });

  it("asks nothing for Discard once the status names no change of the file", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.status": GitFixtures.status([]).toJson() });
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".more").click();
    await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=discard]")));
    document.querySelector<HTMLElement>("button[nol-menu-item][data-action=discard]")?.click();
    await Wait.drainedAsync();

    expect([document.querySelector("nol-git-discard-dialog"), screen.requested("git.journal"), screen.requested("git.discard")]).toEqual([null, [], []]);
  });

  it("offers Open file and Unstage all changes in this file, and no discard, in More actions for a staged file", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson() }, true);
    await screen.untilEditorAsync();
    screen.find(".more").click();
    await Wait.until(() => document.querySelectorAll("button[nol-menu-item][data-action=open]").length > 0);

    expect([...document.querySelectorAll("button[nol-menu-item]")].map(t => t.getAttribute("data-action"))).toEqual(["open", "unstage", "whitespace"]);
  });

  it("unstages a staged file whole from More actions", async () => {
    const screen: GitDiffScreen = GitDiffScreen.render({ "git.fileTexts": changed.toJson(), "git.unstage": null }, true);
    await screen.untilEditorAsync();
    await Wait.until(() => !Object.isNull(screen.state.status()));
    screen.find(".more").click();
    await Wait.until(() => !Object.isNull(document.querySelector("button[nol-menu-item][data-action=unstage]")));
    document.querySelector<HTMLElement>("button[nol-menu-item][data-action=unstage]")?.click();
    await Wait.until(() => screen.requested("git.unstage").length === 1);

    expect(screen.requested("git.unstage")).toEqual([expect.objectContaining({ paths: ["src/a.ts"] })]);
  });
});
