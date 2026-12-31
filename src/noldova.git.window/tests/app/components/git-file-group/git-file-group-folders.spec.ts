/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { ConflictKind, FailureCode, FileState, GitJournal, StatusEntry, SubmoduleStatus } from "@noldova/git.protocol";
import { AppearanceFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { Resources } from "../../../../src/resources.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent's folder rows", () => {
  it("stages or unstages every file under a folder from its row, its nested folders' files included, and no file of another folder or group", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.stage": null, "git.unstage": null,
      "git.status": GitFixtures.status([...["src/a.ts", "src/app/b.ts", "srcs/c.ts", "docs/d.md"].map(t => GitFileRows.changed(t)), GitFileRows.staged("src/s.ts")]).toJson()
    }, ".body", [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "stageAsync"), vi.spyOn(view.state, "unstageAsync")];
    await view.clickAsync(".more");

    const labels: readonly (string | null)[] = view.all(".folder-row .move").map(t => t.getAttribute("aria-label"));
    const docs: HTMLElement = view.folderRow("docs");
    const docsButtons: readonly HTMLElement[] = [...view.folderRowOf("docs").querySelectorAll<HTMLElement>(".actions button")];
    const tooltips: readonly string[] = await view.tooltipsWhileHoveringAsync([docs, ...docsButtons], "Stage");
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Stage src']"), writes);
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Stage src/app']"), writes);
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Unstage src']"), writes);

    const folder: string = GitFixtures.folder;
    expect(labels).toEqual(["Unstage src", "Stage docs", "Stage src", "Stage src/app", "Stage srcs"]);
    expect(tooltips).toEqual(["Discard changes", "Stage"]);
    expect(view.all(".folder-row .discard").map(t => t.getAttribute("aria-label"))).toEqual(["Discard changes to docs", "Discard changes to src", "Discard changes to src/app",
      "Discard changes to srcs"]);
    expect(view.context.callsOf("requestAsync").filter(t => t[0] === "git.stage" || t[0] === "git.unstage")).toEqual([
      ["git.stage", { folder, paths: ["src/a.ts", "src/app/b.ts"], basedOn: "f1", progress: expect.any(String) }],
      ["git.stage", { folder, paths: ["src/app/b.ts"], basedOn: "f1", progress: expect.any(String) }],
      ["git.unstage", { folder, paths: ["src/s.ts"], basedOn: "f1" }]
    ]);
  });

  it("names only the action in the tooltips of a file's and a folder's buttons, staged or not, and the path in the buttons' accessible names", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFileRows.changed("docs/d.md"), GitFileRows.staged("src/s.ts")]).toJson()
    }, ".body", [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    const buttonsOf = (path: string): readonly HTMLElement[] =>
      [...view.fileName(path).closest(".file")?.querySelectorAll<HTMLElement>(".discard, .move") ?? []];
    const changed: readonly HTMLElement[] = buttonsOf("docs/d.md");
    const staged: readonly HTMLElement[] = buttonsOf("src/s.ts");
    const folder: readonly HTMLElement[] = [...view.folderRowOf("src").querySelectorAll<HTMLElement>(".actions button")];

    const ofChanged: readonly string[] = await view.tooltipsWhileHoveringAsync([view.fileName("docs/d.md"), ...changed], "Stage");
    const ofStaged: readonly string[] = await view.tooltipsWhileHoveringAsync([view.fileName("src/s.ts"), ...staged], "Unstage");
    const ofFolder: readonly string[] = await view.tooltipsWhileHoveringAsync([view.folderRow("src"), ...folder], "Unstage");

    expect([ofChanged, ofStaged, ofFolder]).toEqual([["Discard changes", "Stage"], ["Unstage"], ["Unstage"]]);
    expect([...changed, ...staged, ...folder].map(t => t.getAttribute("aria-label")))
      .toEqual(["Discard changes to docs/d.md", "Stage docs/d.md", "Unstage src/s.ts", "Unstage src"]);
  });

  it("discards a Changes folder's files only after asking, naming the folder and its file count with the undo note, and says untracked ones are deleted", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.discard": null, "git.journal": new GitJournal([], true).toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified), GitFileRows.staged("s.ts"), GitFileRows.changed("docs/a.md"), GitFixtures.entry("docs/new/b.md", FileState.Untracked, FileState.Untracked),
        ...["tmp/x.log", "tmp/y.log", "new/z.log"].map(t => GitFixtures.entry(t, FileState.Untracked, FileState.Untracked)), GitFileRows.changed("other.md")]).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const discards = [vi.spyOn(view.state, "discardAsync")];
    await view.clickAsync(".more");

    const untracked: string = await rows.askDiscardAsync("tmp");
    await rows.answerDiscardAsync(".cancel", discards);
    const single: string = await rows.askDiscardAsync("new");
    await rows.answerDiscardAsync(".cancel", discards);
    const mixed: string = await rows.askDiscardAsync("docs");
    await rows.answerDiscardAsync(".discard", discards);

    expect(untracked).toBe("Discard changes?|The two files in tmp aren't tracked, so discarding deletes them. A checkpoint is kept, so you can undo it.");
    expect(single).toBe("Discard changes?|The one file in new isn't tracked, so discarding deletes it. A checkpoint is kept, so you can undo it.");
    expect(mixed).toBe("Discard changes?|The changes to the two files in docs will be lost: each goes back to what is staged, or is deleted if it isn't tracked. A checkpoint is kept, so you can undo it.");
    expect(view.requested("git.discard")).toEqual([{ folder: GitFixtures.folder, paths: ["docs/a.md", "docs/new/b.md"], basedOn: "f1" }]);
  });

  it("discards a folder's counted files based on the status its dialog counted from, leaving submodules out, and asks again when it moved, unless the folder emptied", async () => {
    const submodule: StatusEntry = new StatusEntry("docs/lib", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, new SubmoduleStatus(true, false, false), null, null);
    const others: readonly StatusEntry[] = [GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified), GitFileRows.staged("s.ts")];
    let shown: readonly StatusEntry[] = [...others, GitFileRows.changed("docs/a.md"), GitFileRows.changed("docs/b.md"), submodule, GitFileRows.changed("other.md")];
    let fingerprint: string = "f1";
    const basedOn = (request: unknown): unknown => (request as { readonly basedOn: unknown }).basedOn;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => basedOn(view.requested("git.discard").at(-1)) === fingerprint ? null : GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const discards = [vi.spyOn(view.state, "discardAsync")];
    const dialogText = (): string => document.querySelector("nol-git-discard-dialog .text")?.textContent ?? "";
    const moveAsync = async (entries: readonly StatusEntry[], moved: string): Promise<void> => {
      shown = entries;
      fingerprint = moved;
      await view.state.refreshAsync();
    };

    const counted: string = await rows.askDiscardAsync("docs");
    await moveAsync([...shown, GitFileRows.changed("docs/c.md")], "f2");
    await rows.answerDiscardAsync(".discard", discards);
    await view.untilAsync(() => dialogText() !== "");
    const recounted: string = dialogText();
    await moveAsync([...others, GitFileRows.changed("other.md")], "f3");
    await rows.answerDiscardAsync(".discard", discards);
    await view.untilAsync(() => view.texts("nol-git-file-group:nth-of-type(3) .count").join() === "1");

    expect([counted, recounted]).toEqual([
      "Discard changes?|The changes to the two files in docs will be lost: each goes back to what is staged, or is deleted if it isn't tracked. A checkpoint is kept, so you can undo it.",
      "The changes to the three files in docs will be lost: each goes back to what is staged, or is deleted if it isn't tracked. A checkpoint is kept, so you can undo it."
    ]);
    expect(view.requested("git.discard")).toEqual([
      { folder: GitFixtures.folder, paths: ["docs/a.md", "docs/b.md"], basedOn: "f1" },
      { folder: GitFixtures.folder, paths: ["docs/a.md", "docs/b.md", "docs/c.md"], basedOn: "f2" }
    ]);
    expect([view.context.callsOf("postNotificationAsync"), document.querySelector("nol-git-discard-dialog")]).toEqual([[], null]);
  });

  const odd = (path: string, bytes: string, isStaged: boolean): StatusEntry => new StatusEntry(path, bytes, null, undefined,
    isStaged ? FileState.Modified : FileState.Unmodified, isStaged ? FileState.Unmodified : FileState.Modified, null, null, null, null);
  const oddFiles = (isStaged: boolean): readonly StatusEntry[] => [odd("dir/b\ufffd", "ZGlyL2L/", isStaged), odd("dir/b\ufffd", "ZGlyL2L+", isStaged),
    isStaged ? GitFileRows.staged("dir/c") : GitFileRows.changed("dir/c")];

  it.each([["Stage", "git.stage", false], ["Unstage", "git.unstage", true]] as const)("%ss each file under a folder, and a file on its own, by its bytes when two are shown the same",
    async (action, method, isStaged) => {
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, [method]: null, "git.status": GitFixtures.status(oddFiles(isStaged)).toJson() });
      const rows: GitFileRows = new GitFileRows(view);
      const writes = [vi.spyOn(view.state, "stageAsync"), vi.spyOn(view.state, "unstageAsync")];
      await rows.writeAsync(view.find(`.folder-row .move[aria-label='${action} dir']`), writes);
      await rows.writeAsync(view.find(`.file .move[aria-label='${action} dir/b\ufffd']`), writes);
      await rows.writeAsync(view.find(`.file .move[aria-label='${action} dir/c']`), writes);

      expect(view.requested(method)).toEqual([
        expect.objectContaining({ paths: ["dir/b\ufffd", "dir/b\ufffd", "dir/c"], pathBytes: ["ZGlyL2L/", "ZGlyL2L+", ""] }),
        expect.objectContaining({ paths: ["dir/b\ufffd"], pathBytes: ["ZGlyL2L/"] }),
        expect.not.objectContaining({ pathBytes: expect.anything() })
      ]);
    });

  it.each([["a file", ".file .discard"], ["a folder", ".folder-row .discard"], ["everything", ".discard-all"]] as const)(
    "asks nothing and discards nothing for %s with a name that isn't UTF-8, and says why", async (_, selector) => {
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.discard": null, "git.status": GitFixtures.status(oddFiles(false)).toJson() });
      view.find(selector).click();
      await view.untilAsync(() => view.context.callsOf("postNotificationAsync").length > 0);

      expect(view.context.callsOf("postNotificationAsync").map(t => t[0])).toEqual([GitFixtures.warnedNotice("Discard", Resources.formatDiscardInexact("dir/b\ufffd"))]);
      expect([document.querySelector("nol-git-discard-dialog"), view.requested("git.discard")]).toEqual([null, []]);
    });

  it("never discards a file that took the shown name while the question was open", async () => {
    const plain: StatusEntry = GitFileRows.changed("dir/b\ufffd");
    const others: readonly StatusEntry[] = [GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified), GitFileRows.staged("s.ts")];
    let shown: readonly StatusEntry[] = [...others, plain];
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const discards = [vi.spyOn(view.state, "discardAsync")];
    const askAndMoveAsync = async (entries: readonly StatusEntry[], next: string): Promise<void> => {
      await rows.askDiscardAsync("dir/b\ufffd");
      shown = [...others, ...entries];
      fingerprint = next;
      await view.state.refreshAsync();
      await rows.answerDiscardAsync(".discard", discards);
    };

    await askAndMoveAsync([plain, odd("dir/b\ufffd", "ZGlyL2L/", false)], "f2");
    await view.untilAsync(() => view.context.callsOf("postNotificationAsync").length > 0);
    const warned: readonly unknown[] = view.context.callsOf("postNotificationAsync").map(t => t[0]);
    shown = [...others, plain];
    fingerprint = "f3";
    await view.state.refreshAsync();
    await askAndMoveAsync([odd("dir/b\ufffd", "ZGlyL2L/", false)], "f4");

    expect(warned).toEqual([GitFixtures.warnedNotice("Discard", Resources.formatDiscardInexact("dir/b\ufffd"))]);
    expect(view.requested("git.discard").map(t => Object(t).basedOn)).toEqual(["f1", "f3"]);
    expect([document.querySelector("nol-git-discard-dialog"), view.context.callsOf("postNotificationAsync").length]).toEqual([null, 1]);
  });
});
