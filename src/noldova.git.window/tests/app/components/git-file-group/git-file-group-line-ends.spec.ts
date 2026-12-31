/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode, FileState, GitJournal, LineCounts, StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent with changed line endings", () => {
  const only: LineCounts = new LineCounts(0, 0, undefined, true);
  const ended = (path: string): StatusEntry => GitFixtures.entry(path, FileState.Unmodified, FileState.Modified, only);
  const five: readonly StatusEntry[] = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"].map(ended);
  const others: readonly StatusEntry[] = [
    GitFixtures.entry("besides.ts", FileState.Unmodified, FileState.Modified, new LineCounts(1, 1, undefined, true)),
    GitFixtures.entry("staged.ts", FileState.Modified, FileState.Unmodified, only),
    GitFixtures.entry("real.ts", FileState.Unmodified, FileState.Modified, new LineCounts(3, 0)),
    GitFixtures.entry("new.ts", FileState.Unmodified, FileState.Untracked, new LineCounts(0, 0))
  ];
  const run: StatusEntry = new StatusEntry("run.sh", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, new LineCounts(0, 0), undefined, null, true);
  const mark: StatusEntry = GitFixtures.entry("mark.ts", FileState.Unmodified, FileState.Modified, new LineCounts(0, 0, undefined, false, true));
  const dialogText = (): string => [".nol-dialog-title", ".text", ".discard"].map(t => document.querySelector(`nol-git-discard-dialog ${t}`)?.textContent?.trim() ?? "").join("|");

  const isOff = (view: GitViewFixture): readonly boolean[] => [".restore-formats", ".stage-formats"].map(t => view.find(t).matches(":disabled"));
  const pressAsync = async (view: GitViewFixture, button: string): Promise<void> => {
    await view.untilAsync(() => !view.find(button).matches(":disabled"));
    view.find(button).click();
  };

  // Six such files, of which the first gets real text once `edit` is called. The next counted read then waits for `settle`, and fails when that asks for it.
  const renderEditedAsync = async (): Promise<readonly [GitViewFixture, () => void, (isRead: boolean) => void]> => {
    let settle: (isRead: boolean) => void = () => undefined;
    const counts: Promise<boolean> = new Promise<boolean>(resolve => {
      settle = resolve;
    });
    let isEdited: boolean = false;
    const files: readonly StatusEntry[] = [...five, ended("f.ts")];
    const edited: StatusEntry = GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified, new LineCounts(1, 1, undefined, true));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(files).toJson() });
    await view.untilAsync(() => view.all(".format-note").length === 1 && !isOff(view).includes(true));
    view.context.answer("requestAsync", async (method: string, params: unknown) => {
      const fingerprint: string = isEdited ? "f2" : "f1";
      const text: string = JSON.stringify(params) ?? "";
      if (method === "git.stage" || method === "git.discard") {
        if (!text.includes(`"basedOn":"${fingerprint}"`))
          throw GitFixtures.failure(FailureCode.Stale);
        return null;
      }
      if (method !== "git.status")
        return GitFixtures.answerFor({ ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson() }, method);
      if (text.includes(`"counted":false`))
        return GitFixtures.status(files.map(t => GitFixtures.entry(t.path, t.index, t.worktree, null)), null, { fingerprint }).toJson();
      if (isEdited && !await counts)
        throw GitFixtures.failure(FailureCode.TimedOut);
      return GitFixtures.status(isEdited ? [edited, ...files.slice(1)] : files, null, { fingerprint }).toJson();
    });

    return [view, () => {
      isEdited = true;
    }, settle];
  };
  const writesOf = (view: GitViewFixture): readonly unknown[] => ["git.discard", "git.stage"].flatMap(t => view.requested(t))
    .map(t => [Object(t).basedOn, Object(t).paths]);

  it("marks a row whose only change is its line endings, byte order mark or executable bit in the place of its counts", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([...five.slice(0, 1), ...others.slice(0, 2), mark, run]).toJson() });
    await view.clickAsync(".more");

    expect(view.all(".file .name").map(t => [...t.querySelectorAll(".path, .counts")].map(u => u.textContent).join(" "))).toEqual([
      "staged.ts line endings", "a.ts line endings", "besides.ts +1\u22121", "mark.ts byte order mark", "run.sh executable bit"
    ]);
    expect(view.all(".format-note")).toEqual([]);
  });

  it("says once from five such files on what they are, with both actions inside the group at its narrowest and its widest", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([...five, ...others]).toJson() });
    const group: HTMLElement = view.find("nol-git-file-group:nth-of-type(2)");
    const isInside = (width: string): readonly boolean[] => {
      group.style.width = width;
      const box: DOMRect = group.getBoundingClientRect();
      return [".format-note-text", ".restore-formats", ".stage-formats"].map(t => {
        const part: HTMLElement = GitFileRows.partOf(group, t);
        const inner: DOMRect = part.getBoundingClientRect();
        return inner.left >= box.left && inner.right <= box.right && part.scrollWidth <= part.offsetWidth;
      });
    };

    expect(view.texts(".format-note-text, .format-note button")).toEqual(["Only the line endings changed in five files.", "Restore", "Stage"]);
    expect([isInside("14rem"), isInside("40rem")]).toEqual([[true, true, true], [true, true, true]]);
  });

  it("names every kind of change such files have, counts them all, and puts back or stages them and no other", async () => {
    const files: readonly StatusEntry[] = [...five.slice(0, 3), mark, run];
    const paths: readonly string[] = files.map(t => t.path);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.stage": null, "git.discard": null,
      "git.status": GitFixtures.status([...files, ...others]).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const note: readonly string[] = view.texts(".format-note-text");
    await pressAsync(view, ".restore-formats");
    await view.untilAsync(() => dialogText() !== "||");
    const question: string = dialogText();
    await rows.answerDiscardAsync(".discard", [vi.spyOn(view.state, "discardAsync")]);
    const stages = vi.spyOn(view.state, "stageAsync");
    await pressAsync(view, ".stage-formats");
    await GitFileRows.settleAsync([stages]);

    expect(note).toEqual(["Only line endings, byte order marks or executable bits changed in five files."]);
    expect(question).toBe("Restore five files?|Five files in the working folder go back to what is staged. Only their line endings, byte order marks or executable bits changed. "
      + "A checkpoint is kept, so you can undo it.|Restore");
    expect([view.requested("git.discard"), view.requested("git.stage")].map(t => t.map(u => Object(u).paths.toSorted()))).toEqual([[paths.toSorted()], [paths.toSorted()]]);
  });

  it("leaves out every file whose path may be another's too, from the summary and both actions, also once a refresh brings one", async () => {
    const odd = (path: string, bytes: string, counts: LineCounts, isExecutable?: boolean): StatusEntry =>
      new StatusEntry(path, bytes, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, counts, undefined, null, isExecutable);
    const zero: LineCounts = new LineCounts(0, 0);
    const files: readonly StatusEntry[] = [...five, ended("f\ufffd.ts"),
      odd("new\ufffd.sh", "bmV3/y5zaA==", zero, true), GitFixtures.entry("new\ufffd.sh", FileState.Unmodified, FileState.Untracked, new LineCounts(4, 0)),
      odd("edited\ufffd.ts", "ZWRpdGVk/y50cw==", only), GitFixtures.entry("edited\ufffd.ts", FileState.Unmodified, FileState.Modified, new LineCounts(3, 1)),
      odd("two\ufffd.ts", "dHdv/y50cw==", new LineCounts(3, 1)), ended("two\ufffd.ts"), odd("alone\ufffd.ts", "YWxvbmX/LnRz", only)];
    let shown: readonly StatusEntry[] = files;
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.stage": null, "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => JSON.stringify(view.requested("git.discard").at(-1)).includes(`"basedOn":"${fingerprint}"`) ? null : GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "discardAsync")];
    const stages = vi.spyOn(view.state, "stageAsync");
    const note: readonly string[] = view.texts(".format-note-text");
    await pressAsync(view, ".stage-formats");
    await GitFileRows.settleAsync([stages]);
    await pressAsync(view, ".restore-formats");
    await view.untilAsync(() => dialogText() !== "||");
    shown = [...files, odd("f\ufffd.ts", "Zv8udHM=", zero, true)];
    fingerprint = "f2";
    await view.state.refreshAsync();
    await rows.answerDiscardAsync(".discard", writes);
    await view.untilAsync(() => dialogText() !== "||");
    const question: string = dialogText();
    await rows.answerDiscardAsync(".discard", writes);

    const exact: readonly string[] = five.map(t => t.path);
    expect([note, view.texts(".format-note-text")]).toEqual([["Only the line endings changed in six files."], ["Only the line endings changed in five files."]]);
    expect(question).toContain("Restore five files?|Five files in the working folder go back");
    expect([view.requested("git.stage").map(t => Object(t).paths), writesOf(view).filter((_, index) => index < 2)])
      .toEqual([[[...exact, "f\ufffd.ts"]], [["f1", [...exact, "f\ufffd.ts"]], ["f2", exact]]]);
  });

  it("says nothing above staged files, however many of them changed only their line endings", async () => {
    const staged: readonly StatusEntry[] = five.map(t => GitFixtures.entry(t.path, FileState.Modified, FileState.Unmodified, only));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([...staged, ...others]).toJson() });

    expect([view.texts(".counts.format").length > 0, view.all(".format-note")]).toEqual([true, []]);
  });

  it("stages only those files", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null, "git.status": GitFixtures.status([...five, ...others]).toJson() });
    const stages = vi.spyOn(view.state, "stageAsync");
    await pressAsync(view, ".stage-formats");
    await GitFileRows.settleAsync([stages]);

    expect(view.requested("git.stage")).toEqual([{ folder: GitFixtures.folder, paths: five.map(t => t.path), basedOn: "f1", progress: expect.any(String) }]);
  });

  it("restores only those files after asking, asks again with the new count when the status moved meanwhile, and changes nothing on Cancel or once none is left", async () => {
    let shown: readonly StatusEntry[] = [...five, ...others];
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => JSON.stringify(view.requested("git.discard").at(-1)).includes(`"basedOn":"${fingerprint}"`) ? null : GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "discardAsync")];
    const askAsync = async (): Promise<string> => {
      await view.untilAsync(() => dialogText() !== "||");
      return dialogText();
    };
    const moveAsync = async (entries: readonly StatusEntry[], next: string): Promise<void> => {
      shown = entries;
      fingerprint = next;
      await view.state.refreshAsync();
    };

    await pressAsync(view, ".restore-formats");
    const first: string = await askAsync();
    await rows.answerDiscardAsync(".cancel", writes);
    const cancelled: number = view.requested("git.discard").length;
    await pressAsync(view, ".restore-formats");
    await askAsync();
    await moveAsync([...five, ended("f.ts"), ...others], "f2");
    await rows.answerDiscardAsync(".discard", writes);
    const again: string = await askAsync();
    await rows.answerDiscardAsync(".discard", writes);
    await pressAsync(view, ".restore-formats");
    await askAsync();
    await moveAsync(others, "f3");
    await rows.answerDiscardAsync(".discard", writes);

    expect([first, again, cancelled]).toEqual([
      "Restore five files?|Five files in the working folder go back to what is staged. Only their line endings changed. A checkpoint is kept, so you can undo it.|Restore",
      "Restore six files?|Six files in the working folder go back to what is staged. Only their line endings changed. A checkpoint is kept, so you can undo it.|Restore", 0
    ]);
    const paths: readonly string[] = five.map(t => t.path);
    expect(view.requested("git.discard")).toEqual([["f1", paths], ["f2", [...paths, "f.ts"]], ["f2", [...paths, "f.ts"]]]
      .map(([basedOn, files]) => ({ folder: GitFixtures.folder, paths: files, basedOn })));
    expect(document.querySelector("nol-git-discard-dialog")).toBeNull();
  });

  it.each([["are read", true], ["fail", false]] as const)("neither restores nor stages by the counts of the status before, until the new ones %s", async (_, isRead) => {
    const [view, edit, settle] = await renderEditedAsync();
    edit();
    await view.state.refreshAsync();
    // Pressed before the view has drawn the buttons again.
    const early: readonly boolean[] = isOff(view);
    view.find(".restore-formats").click();
    view.find(".stage-formats").click();
    await view.untilAsync(() => !isOff(view).includes(false));
    const held: readonly unknown[] = [view.texts(".format-note-text"), dialogText(), writesOf(view)];
    settle(isRead);
    if (isRead) {
      await pressAsync(view, ".stage-formats");
      await vi.waitUntil(() => writesOf(view).length > 0);
    }
    else
      await expect(view.state.isRecountedAsync(GitFixtures.folder, "Restore")).resolves.toBe(false);

    expect([early, held]).toEqual([[false, false], [["Only the line endings changed in six files."], "||", []]]);
    expect([writesOf(view), isRead || !isOff(view).includes(false)]).toEqual([isRead ? [["f2", ["b.ts", "c.ts", "d.ts", "e.ts", "f.ts"]]] : [], true]);
  });

  it.each([["asks again by the new counts", true], ["says that nothing was restored once they fail", false]] as const)("%s when the files changed while the question was open", async (_, isRead) => {
    const [view, edit, settle] = await renderEditedAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const all: readonly string[] = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts"];
    await pressAsync(view, ".restore-formats");
    await view.untilAsync(() => dialogText() !== "||");
    edit();
    GitFileRows.partOf(document, "nol-git-discard-dialog .discard").click();
    await vi.waitUntil(() => view.state.status()?.fingerprint === "f2" && !view.state.busy());
    await view.fixture.whenStable();
    const held: readonly unknown[] = [dialogText(), writesOf(view)];
    settle(isRead);
    if (isRead) {
      await view.untilAsync(() => dialogText() !== "||");
      const question: string = dialogText();
      await rows.answerDiscardAsync(".discard", [vi.spyOn(view.state, "discardAsync")]);
      expect(question).toContain("Restore five files?|Five files in the working folder go back");
    }
    else
      await vi.waitUntil(() => view.context.callsOf("postNotificationAsync").length > 0);

    expect(held).toEqual(["||", [["f1", all]]]);
    expect(writesOf(view)).toEqual([["f1", all], ...isRead ? [["f2", all.slice(1)]] : []]);
    expect([dialogText(), view.context.callsOf("postNotificationAsync")]).toEqual(["||", isRead ? [] : [[GitFixtures.warnedNotice("Restore",
      "The files changed meanwhile and their lines couldn't be counted again, so nothing was restored.")]]]);
  });
});
