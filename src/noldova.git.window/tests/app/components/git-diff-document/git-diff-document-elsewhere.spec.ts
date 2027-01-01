/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FailureCode, FileState, GitFileTexts, type JsonValue } from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitViewStateService } from "../../../../src/app/services/git-view-state.service.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitDiffScreen } from "../../../fixtures/git-diff-screen.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent, staging and unstaging once the view shows another repository", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);

  const basedOn: (params: unknown) => unknown = params => params instanceof Object && "basedOn" in params ? params.basedOn : null;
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
