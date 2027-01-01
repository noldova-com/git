/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FailureCode, FileState, GitFileTexts, type JsonValue, StatusEntry } from "@noldova/git.protocol";
import { describe, expect, it, vi } from "vitest";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitDiffScreen } from "../../../fixtures/git-diff-screen.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent, staging and unstaging the whole file", () => {
  const changed: GitFileTexts = new GitFileTexts("src/a.ts", "one\ntwo\n", "one\n2\n", false, false);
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
});
