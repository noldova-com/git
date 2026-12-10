/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { ConflictKind, FailureCode, FileState, GitJournal, StatusEntry, SubmoduleStatus } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent's section headers", () => {
  const untracked = (path: string): StatusEntry => GitFixtures.entry(path, FileState.Untracked, FileState.Untracked);
  const entries: readonly StatusEntry[] = [
    GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    GitFileRows.staged("s1.ts"), GitFileRows.staged("s2.ts"),
    GitFileRows.changed("c1.ts"), GitFileRows.changed("c2.ts"), GitFileRows.changed("c3.ts"), untracked("n1.ts"), untracked("n2.ts")
  ];
  const statusOf = (shown: readonly StatusEntry[]): JsonValue => GitFixtures.status(shown).toJson();
  const toggleOf = (view: GitViewFixture, group: number): HTMLElement => view.find(`nol-git-file-group:nth-of-type(${group}) .nol-section-header-toggle`);
  const headerOf = (view: GitViewFixture, group: number): HTMLElement => view.find(`nol-git-file-group:nth-of-type(${group}) nol-section-header`);
  const pathsIn = (view: GitViewFixture, group: number): readonly string[] =>
    view.all(`nol-git-file-group:nth-of-type(${group}) .file .path`).map(t => t.textContent ?? "");

  it("folds Staged and Changes from the caret or the name, the caret first and turned while folded, and moves the next group up, leaving Conflicts unfolding", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": statusOf(entries) });
    await view.clickAsync(".more");
    const changesTop: number = headerOf(view, 3).getBoundingClientRect().top;
    const caret: HTMLElement = view.find("nol-git-file-group:nth-of-type(2) .nol-section-header-caret");
    const caretFirst: boolean = caret.getBoundingClientRect().right <= view.find("nol-git-file-group:nth-of-type(2) .nol-section-header-label").getBoundingClientRect().left;
    const openTurn: string = getComputedStyle(caret).rotate;

    view.find("nol-git-file-group:nth-of-type(2) .nol-section-header-caret").click();
    await view.untilAsync(() => pathsIn(view, 2).length === 0);
    const folded: readonly unknown[] = [toggleOf(view, 2).getAttribute("aria-expanded"), [openTurn, getComputedStyle(caret).rotate],
      headerOf(view, 3).getBoundingClientRect().top < changesTop, pathsIn(view, 3).length];
    view.find("nol-git-file-group:nth-of-type(2) .nol-section-header-label").click();
    await view.untilAsync(() => pathsIn(view, 2).length === 2);

    expect([caretFirst, view.all("nol-git-file-group:nth-of-type(1) .nol-section-header-toggle").length, toggleOf(view, 2).getAttribute("aria-controls"),
      document.getElementById(toggleOf(view, 2).getAttribute("aria-controls") ?? "")?.closest("nol-git-file-group") === view.find("nol-git-file-group:nth-of-type(2)")])
      .toEqual([true, 0, expect.stringMatching(/^nol-git-file-group-\d+$/), true]);
    expect(folded).toEqual(["false", ["none", "-90deg"], true, 5]);
    expect([toggleOf(view, 2).getAttribute("aria-expanded"), pathsIn(view, 2)]).toEqual(["true", ["s1.ts", "s2.ts"]]);
  });

  it("keeps a group folded while the view is open, also when it empties and comes back", async () => {
    let shown: readonly StatusEntry[] = entries;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => statusOf(shown) });
    toggleOf(view, 3).click();
    await view.untilAsync(() => pathsIn(view, 3).length === 0);

    shown = entries.filter(t => t.worktree === FileState.Unmodified);
    await view.state.refreshAsync();
    await view.untilAsync(() => view.all("nol-git-file-group").length === 2);
    shown = entries;
    await view.state.refreshAsync();
    await view.untilAsync(() => view.all("nol-git-file-group").length === 3);

    expect([toggleOf(view, 3).getAttribute("aria-expanded"), pathsIn(view, 3), view.texts("nol-git-file-group:nth-of-type(3) .count")]).toEqual(["false", [], ["5"]]);
  });

  it("ends Staged's header with Unstage all and Changes' with Discard all and Stage all, icon buttons after the count, centered in the header, with tooltips", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": statusOf(entries) }, ".body", [TooltipFixture.atOnce]);
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(async () => {
      (await AppearanceFixture.parkPointerAsync()).remove();
      AppearanceFixture.reset();
    });
    await view.fixture.whenStable();
    const actionsOf = (group: number): readonly HTMLElement[] =>
      [...headerOf(view, group).querySelectorAll<HTMLElement>("[nolSectionHeaderDetail], [nolSectionHeaderAction]")];
    const classesOf = (group: number): readonly string[] => actionsOf(group).map(t => ["count", "layout", "discard-all", "move-all"].find(c => t.classList.contains(c)) ?? "");
    const header: DOMRect = headerOf(view, 3).getBoundingClientRect();
    const buttons: readonly HTMLElement[] = [view.find("nol-git-file-group:nth-of-type(2) .move-all"), view.find("nol-git-file-group:nth-of-type(3) .discard-all"),
      view.find("nol-git-file-group:nth-of-type(3) .move-all")];
    const centers: readonly number[] = buttons.slice(1).map(t => view.rem((t.getBoundingClientRect().top + t.getBoundingClientRect().bottom - header.top - header.bottom) / 2));
    const lefts: readonly number[] = actionsOf(3).map(t => t.getBoundingClientRect().left);
    const tooltips: readonly string[] = await view.tooltipsWhileHoveringAsync([...buttons], "Stage all");

    expect([classesOf(1), classesOf(2), classesOf(3)]).toEqual([["count", "layout"], ["count", "layout", "move-all"], ["count", "layout", "discard-all", "move-all"]]);
    expect(buttons.map(t => [t.getAttribute("aria-label"), t.querySelector(".material-symbols-rounded")?.textContent?.trim()]))
      .toEqual([["Unstage all", "remove"], ["Discard all", "undo"], ["Stage all", "add"]]);
    expect(tooltips).toEqual(["Unstage all", "Discard all", "Stage all"]);
    expect(centers.map(t => Math.abs(t) < 0.0625)).toEqual([true, true]);
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
    expect([view.rem(header.height), view.rem(header.right - (buttons.at(-1)?.getBoundingClientRect().right ?? 0))]).toEqual([1.75, 0.25]);
  });

  it("stages, unstages and discards every change of its group, also those past the list's first rows, discarding only once confirmed with the counts", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.stage": null, "git.unstage": null, "git.discard": null, "git.journal": new GitJournal([], true).toJson(), "git.status": statusOf(entries)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "stageAllAsync"), vi.spyOn(view.state, "unstageAllAsync"), vi.spyOn(view.state, "discardAllAsync")];
    const hidden: readonly string[] = view.texts(".more");

    const askAsync = async (): Promise<string> => {
      view.find("nol-git-file-group:nth-of-type(3) .discard-all").click();
      await view.untilAsync(() => (document.querySelector("nol-git-discard-dialog .text")?.textContent ?? "") !== "");
      return [document.querySelector("nol-git-discard-dialog .nol-dialog-title")?.textContent, document.querySelector("nol-git-discard-dialog .text")?.textContent].join("|");
    };
    const asked: string = await askAsync();
    await rows.answerDiscardAsync(".cancel", writes);
    const cancelled: number = view.requested("git.discard").length;
    await askAsync();
    await rows.answerDiscardAsync(".discard", writes);
    await rows.clickInGroupAsync(3, ".move-all", writes);
    await rows.clickInGroupAsync(2, ".move-all", writes);

    const folder: string = GitFixtures.folder;
    expect([hidden, asked, cancelled]).toEqual([["and three more"], "Discard changes?|The changes to all five files in the working folder will be lost: the tracked ones go back "
      + "to what is staged, and the two new files are deleted. A checkpoint is kept, so you can undo it.", 0]);
    expect(view.context.callsOf("requestAsync").filter(t => ["git.stage", "git.unstage", "git.discard"].includes(String(t[0])))).toEqual([
      ["git.discard", { folder, paths: [], basedOn: "f1", all: true }],
      ["git.stage", { folder, paths: [], basedOn: "f1", all: true, progress: expect.any(String) }],
      ["git.unstage", { folder, paths: [], basedOn: "f1", all: true }]
    ]);
  });

  it("discards only what its dialog counted, leaving submodules out, and asks again with the new counts when the status moved while the dialog was open, unless nothing is left to discard", async () => {
    const submodule: StatusEntry = new StatusEntry("lib", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, new SubmoduleStatus(true, false, false), null, null);
    let shown: readonly StatusEntry[] = [GitFileRows.changed("c1.ts"), untracked("n1.ts"), submodule];
    let fingerprint: string = "f1";
    const basedOn = (request: unknown): unknown => (request as { readonly basedOn: unknown }).basedOn;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => basedOn(view.requested("git.discard").at(-1)) === fingerprint ? null : GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "discardAllAsync")];
    const dialogText = (): string => document.querySelector("nol-git-discard-dialog .text")?.textContent ?? "";

    view.find("nol-git-file-group:nth-of-type(1) .discard-all").click();
    await view.untilAsync(() => dialogText() !== "");
    const counted: string = dialogText();
    shown = [...shown, untracked("n2.ts")];
    fingerprint = "f2";
    await view.state.refreshAsync();
    await rows.answerDiscardAsync(".discard", writes);
    await view.untilAsync(() => dialogText() !== "");
    const recounted: string = dialogText();
    await rows.answerDiscardAsync(".discard", writes);
    view.find(".discard-all").click();
    await view.untilAsync(() => dialogText() !== "");
    shown = [submodule];
    fingerprint = "f3";
    await view.state.refreshAsync();
    await rows.answerDiscardAsync(".discard", writes);
    await view.untilAsync(() => view.texts(".count").join() === "1");
    const asked: boolean = !Object.isNull(document.querySelector("nol-git-discard-dialog"));

    expect([counted, recounted]).toEqual([
      "The changes to both files in the working folder will be lost: the tracked ones go back to what is staged, and the one new file is deleted. A checkpoint is kept, so you can undo it.",
      "The changes to all three files in the working folder will be lost: the tracked ones go back to what is staged, and the two new files are deleted. A checkpoint is kept, so you can undo it."
    ]);
    expect(view.requested("git.discard")).toEqual([
      { folder: GitFixtures.folder, paths: [], basedOn: "f1", all: true },
      { folder: GitFixtures.folder, paths: [], basedOn: "f2", all: true },
      { folder: GitFixtures.folder, paths: [], basedOn: "f2", all: true }
    ]);
    expect([view.context.callsOf("postNotificationAsync"), asked, view.find(".discard-all").hasAttribute("disabled")]).toEqual([[], false, true]);
  });
});
