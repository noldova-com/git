/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { TextMateTokenizer } from "@noldova/code.editor.textmate";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { ConflictKind, FailureCode, FileState, GitDiff, GitJournal, LineCounts, LineKind, type StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { GitFileGroupComponent } from "../../../../src/app/components/git-file-group/git-file-group.component.ts";
import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { DiffRowBuilds } from "../../../fixtures/diff-row-builds.fixture.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import type { HunkGaps } from "../../../fixtures/hunk-gaps.fixture.ts";

describe("GitFileGroupComponent", () => {
  const entries = [
    GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    GitFixtures.entry("src/b.ts", FileState.Modified, FileState.Unmodified, new LineCounts(12, 1)),
    GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified, new LineCounts(4, 1)),
    GitFixtures.entry("d.ts", FileState.Untracked, FileState.Untracked, new LineCounts(9, 0)),
    GitFixtures.entry("e.png", FileState.Untracked, FileState.Untracked, null)
  ];

  it("draws each group's title and count, and each row's name, folder, counts or conflict kind, then its state", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson() });
    view.state.fileLayout.set(GitFileLayout.List);
    await view.fixture.whenStable();

    expect(view.texts("nol-section-header [role=heading], nol-section-header .count")).toEqual(["Conflicts", "1", "Staged", "1", "Changes", "3"]);
    expect(view.all("nol-git-file-group").map(t => [...t.querySelectorAll("nol-section-header [nolSectionHeaderDetail], nol-section-header [nolSectionHeaderAction]")]
      .map(u => ["count", "layout", "move-all"].find(c => u.classList.contains(c))))).toEqual([["count", "layout"], ["count", "layout", "move-all"], ["count", "layout", "move-all"]
    ]);
    expect(view.all(".file .name").map(t => [...t.querySelectorAll(".state, .path, .kind, .counts")].map(u => u.textContent).join(" "))).toEqual([
      "a.ts Both changed !", "src/b.ts +12−1 M", "docs/c.md +4−1 M", "d.ts +9 U", "e.png U"
    ]);
    expect(view.all(".directory").map(t => t.textContent)).toEqual(["src/", "docs/"]);
    expect(view.all(".state").map(t => t.dataset["tone"])).toEqual(["Conflict", "Modified", "Modified", "Untracked", "Untracked"]);
  });

  it("shows every group as a tree, then by folder or as a list from any group's menu, each folder's files a step in under its icon", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([
        ...["src/s.ts", "src/a.ts"].map(t => GitFixtures.entry(t, FileState.Modified, FileState.Unmodified)),
        ...["z.ts", "docs/c.md", "src/b.ts", "src/app/deep/d.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))
      ]).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);

    await view.clickAsync("nol-git-file-group:nth-of-type(2) .more");
    await view.untilAsync(() => rows.listed().includes("keyboard_arrow_down folder app/deep"));
    const tree: readonly string[] = rows.listed();
    const insets: readonly number[] = [
      rows.insetOf("nol-git-file-group:nth-of-type(2) li:nth-child(3) .folder", ".material-symbols-rounded:nth-child(2)"),
      rows.insetOf("nol-git-file-group:nth-of-type(2) li:nth-child(4) .folder", ".material-symbols-rounded:nth-child(2)"),
      rows.insetOf("nol-git-file-group:nth-of-type(2) li:nth-child(5) .file", "nol-file-badge"),
      rows.insetOf("nol-git-file-group:nth-of-type(2) li:nth-child(6) .file", "nol-file-badge")
    ];
    const treeIcons: readonly string[] = rows.layoutIcons();
    await view.chooseAsync("nol-git-file-group:nth-of-type(2) .layout button", "Folders");
    await view.untilAsync(() => rows.listed().includes("keyboard_arrow_down folder src/app/deep"));
    const folders: readonly string[] = rows.listed();
    const folderIcons: readonly string[] = rows.layoutIcons();
    await view.chooseAsync("nol-git-file-group:nth-of-type(2) .layout button", "Tree");
    await view.untilAsync(() => rows.listed().includes("keyboard_arrow_down folder app/deep"));
    await view.clickAsync("nol-git-file-group:nth-of-type(2) li:nth-child(3) .folder");
    const closed: readonly string[] = rows.listed();
    await view.chooseAsync(".layout button", "List");

    expect(folders).toEqual(["keyboard_arrow_down folder src", "s.ts", "a.ts", "keyboard_arrow_down folder docs", "c.md", "keyboard_arrow_down folder src", "b.ts",
      "keyboard_arrow_down folder src/app/deep", "d.ts", "z.ts"]);
    expect(tree).toEqual(["keyboard_arrow_down folder src", "s.ts", "a.ts", "keyboard_arrow_down folder docs", "c.md", "keyboard_arrow_down folder src", "keyboard_arrow_down folder app/deep", "d.ts",
      "b.ts", "z.ts"]);
    expect(insets).toEqual([1.875, 3.25, 3.25, 1.875]);
    expect([folderIcons, treeIcons]).toEqual([["folder_open", "folder_open"], ["account_tree", "account_tree"]]);
    expect(view.all(".layout button").map(t => t.getAttribute("aria-label"))).toEqual(["Show files as", "Show files as"]);
    expect(closed).toEqual(["keyboard_arrow_down folder src", "s.ts", "a.ts", "keyboard_arrow_down folder docs", "c.md", "chevron_right folder src", "z.ts"]);
    expect(rows.listed()).toEqual(["src/s.ts", "src/a.ts", "z.ts", "docs/c.md", "src/b.ts", "src/app/deep/d.ts"]);
  });

  it("stages and unstages a row or a whole group by its paths", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null, "git.unstage": null, "git.status": GitFixtures.status(entries).toJson() });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "stageAsync"), vi.spyOn(view.state, "unstageAsync")];

    await rows.clickInGroupAsync(1, ".file .move", writes);
    await rows.clickInGroupAsync(2, ".move-all", writes);
    await rows.clickInGroupAsync(3, ".move-all", writes);
    await rows.clickInGroupAsync(2, ".file .move", writes);

    const folder: string = GitFixtures.folder;
    expect(view.context.callsOf("requestAsync").filter(t => t[0] === "git.stage" || t[0] === "git.unstage")).toEqual([
      ["git.stage", { folder, paths: ["a.ts"], basedOn: "f1" }],
      ["git.unstage", { folder, paths: ["src/b.ts"], basedOn: "f1" }],
      ["git.stage", { folder, paths: ["docs/c.md", "d.ts", "e.png"], basedOn: "f1" }],
      ["git.unstage", { folder, paths: ["src/b.ts"], basedOn: "f1" }]
    ]);
  });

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
    const docsRow: HTMLElement | null = docs.closest<HTMLElement>(".folder-row");
    const tooltips: readonly string[] = await view.tooltipsWhileHoveringAsync([docs, ...[...docsRow?.querySelectorAll<HTMLElement>(".actions button") ?? []]], "Stage docs");
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Stage src']"), writes);
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Stage src/app']"), writes);
    await rows.writeAsync(view.find(".folder-row .move[aria-label='Unstage src']"), writes);

    const folder: string = GitFixtures.folder;
    expect(labels).toEqual(["Unstage src", "Stage docs", "Stage src", "Stage src/app", "Stage srcs"]);
    expect(tooltips).toEqual(["docs", "Discard changes to docs", "Stage docs"]);
    expect(view.all(".folder-row .discard").map(t => t.getAttribute("aria-label"))).toEqual(["Discard changes to docs", "Discard changes to src", "Discard changes to src/app",
      "Discard changes to srcs"]);
    expect(view.context.callsOf("requestAsync").filter(t => t[0] === "git.stage" || t[0] === "git.unstage")).toEqual([
      ["git.stage", { folder, paths: ["src/a.ts", "src/app/b.ts"], basedOn: "f1" }],
      ["git.stage", { folder, paths: ["src/app/b.ts"], basedOn: "f1" }],
      ["git.unstage", { folder, paths: ["src/s.ts"], basedOn: "f1" }]
    ]);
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

  it("discards a Changes row only after asking, saying an untracked file is deleted and a tracked one goes back to what is staged", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.discard": null, "git.journal": new GitJournal([]).toJson(), "git.status": GitFixtures.status(entries).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const discards = [vi.spyOn(view.state, "discardAsync")];

    const untracked: string = await rows.askDiscardAsync("d.ts");
    const focused: boolean = document.activeElement?.matches("nol-git-discard-dialog .cancel") ?? false;
    await rows.answerDiscardAsync(".cancel", discards);
    await rows.askDiscardAsync("e.png");
    await userEvent.keyboard("{Escape}");
    await view.untilAsync(() => Object.isNull(rows.discardDialog()));
    const tracked: string = await rows.askDiscardAsync("docs/c.md");
    await rows.answerDiscardAsync(".discard", discards);

    expect(view.all("nol-git-file-group").map(t => t.querySelectorAll(".file .discard").length)).toEqual([0, 0, 3]);
    expect([untracked, focused]).toEqual(["Discard changes?|d.ts isn't tracked, so discarding deletes it. This can't be undone.", true]);
    expect(tracked).toBe("Discard changes?|The changes to docs/c.md in the working folder will be lost, and it goes back to what is staged. This can't be undone.");
    expect(view.requested("git.discard")).toEqual([{ folder: GitFixtures.folder, paths: ["docs/c.md"], basedOn: "f1" }]);
  });

  it("says a discard can be undone while a checkpoint is kept first, and can't be when the journal can't be read", async () => {
    const journals: (JsonValue | Error)[] = [new GitJournal([], true).toJson(), GitFixtures.failure(FailureCode.Unavailable)];
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": () => journals.shift() ?? null, "git.status": GitFixtures.status(entries).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);

    const kept: string = await rows.discardTextAsync();
    const unread: string = await rows.discardTextAsync();

    expect([kept, unread]).toEqual([
      "The changes to docs/c.md in the working folder will be lost, and it goes back to what is staged. A checkpoint is kept, so you can undo it.",
      "The changes to docs/c.md in the working folder will be lost, and it goes back to what is staged. This can't be undone."
    ]);
  });

  it("opens a conflicted file's editor from its name by click or Enter, with no diff or expand button", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson() });
    const conflict: HTMLElement = view.find("nol-git-file-group:nth-of-type(1) .file");
    const group: GitFileGroupComponent = view.fixture.debugElement.query(By.directive(GitFileGroupComponent)).injector.get(GitFileGroupComponent);
    const opened: string[] = [];
    const subscription = group.openConflict.subscribe(t => opened.push(t));
    onTestFinished(() => subscription.unsubscribe());
    const name: HTMLButtonElement = view.find<HTMLButtonElement>("nol-git-file-group:nth-of-type(1) .file .name");

    name.click();
    name.focus();
    await userEvent.keyboard("{Enter}");
    await view.fixture.whenStable();

    expect([name.localName, name.type, name.getAttribute("aria-expanded"), conflict.querySelector(".expand"), conflict.querySelector(".diff")]).toEqual(["button", "button", null, null, null]);
    expect([...conflict.querySelectorAll("button")].map(t => t.matches(".name") || t.matches(".move"))).toEqual([true, true]);
    expect(opened).toEqual(["a.ts", "a.ts"]);
    expect(view.requested("git.diff")).toEqual([]);
  });

  it("shows two files of a group of more than three and a row naming the rest, which shows them all", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(["a.ts", "b.ts", "c.ts", "d.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);

    const before: readonly (readonly string[])[] = [rows.paths(), view.texts(".more")];
    await view.clickAsync(".more");

    expect(before).toEqual([["a.ts", "b.ts"], ["and two more"]]);
    expect([rows.paths(), view.all(".more")]).toEqual([["a.ts", "b.ts", "c.ts", "d.ts"], []]);
    expect(view.texts("nol-section-header .count")).toEqual(["4"]);
  });

  it("keeps the focus when the pressed control goes: N more on the first file it shows, Stage all in the header of the group that takes the files, a row's Unstage on the next row's", async () => {
    const paths: readonly string[] = ["c.ts", "d.ts", "e.ts", "f.ts"];
    let entries: readonly StatusEntry[] = paths.map(t => GitFileRows.changed(t));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null, "git.unstage": null,
      "git.status": () => GitFixtures.status(entries).toJson() });
    const rows: GitFileRows = new GitFileRows(view);

    await rows.pressAsync(view.find(".more"), () => view.all(".more").length === 0);
    const afterMore: boolean = document.activeElement === rows.rowOf("e.ts")?.querySelector(".name");
    entries = paths.map(t => GitFileRows.staged(t));
    await rows.pressAsync(view.find(".move-all"), () => view.texts("nol-section-header [role=heading]").join() === "Staged");
    const afterStageAll: boolean = !Object.isNull(document.activeElement?.closest("nol-git-file-group nol-section-header"));
    entries = [GitFileRows.changed("c.ts"), ...paths.slice(1).map(t => GitFileRows.staged(t))];
    await rows.pressAsync(rows.rowOf("c.ts")?.querySelector(".move"), () => view.texts("nol-section-header [role=heading]").join() === "Staged,Changes");
    const afterUnstage: boolean = document.activeElement === rows.rowOf("d.ts")?.querySelector(".move");

    expect([afterMore, afterStageAll, afterUnstage]).toEqual([true, true, true]);
  });

  it("opens a row's diff under it from its button, wraps its lines, and closes it", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.diff": GitFixtures.diff("docs/c.md", new FixtureLine(LineKind.Context, "a"), new FixtureLine(LineKind.Removed, "b"), new FixtureLine(LineKind.Added, "c")).toJson()
    });
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) li:has(.file)");

    row.querySelector<HTMLElement>(".expand")?.click();
    await view.untilAsync(() => (row.querySelector(".diff")?.textContent ?? "Reading the diff…") !== "Reading the diff…");
    const lines: readonly (string | null)[] = [...row.querySelectorAll(".diff > *")].map(t => `${t.localName}|${GitFileRows.kindOf(t)}|${t.textContent}`);
    row.querySelector<HTMLElement>(".wrap")?.click();
    await view.fixture.whenStable();
    const wrapped: readonly unknown[] = [row.querySelector(".diff")?.classList.contains("wrapped") ?? false, row.querySelector(".wrap")?.getAttribute("aria-pressed") ?? null];
    row.querySelector<HTMLElement>(".wrap")?.click();
    await view.fixture.whenStable();
    row.querySelector<HTMLElement>(".expand")?.click();
    await view.fixture.whenStable();

    expect(lines).toEqual(["div|meta-line|@@ -1,1 +1,2 @@Stage hunk", "div|| a", "button|removed-line|-b", "button|added-line|+c"]);
    expect(wrapped).toEqual([true, "true"]);
    expect([row.querySelector(".diff"), row.querySelector(".wrap")]).toEqual([null, null]);
    expect(view.requested("git.diff")).toEqual([{ folder: GitFixtures.folder, scope: { kind: "Worktree" } }]);
  });

  it("chooses added and removed lines, stages a hunk's chosen lines or the whole hunk, and unstages a staged file's hunk, its action at the hunk's end", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.stageLines": null,
      "git.unstageLines": null,
      "git.diff": new GitDiff([
        ...GitFixtures.diff("docs/c.md", new FixtureLine(LineKind.Context, "a"), new FixtureLine(LineKind.Removed, "b"), new FixtureLine(LineKind.Added, "c")).files,
        ...GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Context, "a"), new FixtureLine(LineKind.Removed, "b"), new FixtureLine(LineKind.Added, "c")).files
      ], 0, 0, false).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) li:has(.file)");
    const writes = [vi.spyOn(view.state, "stageLinesAsync")];

    row.querySelector<HTMLElement>(".expand")?.click();
    await view.untilAsync(() => !Object.isNull(GitFileRows.hunkActionOf(row)));
    const whole: readonly unknown[] = [GitFileRows.hunkActionOf(row)?.textContent, GitFileRows.pressedOf(row)];
    const diff: DOMRect = row.querySelector(".diff")?.getBoundingClientRect() ?? new DOMRect();
    const hunk: DOMRect = row.querySelector(".hunk")?.getBoundingClientRect() ?? new DOMRect();
    const button: DOMRect = GitFileRows.hunkActionOf(row)?.getBoundingClientRect() ?? new DOMRect();
    const padding: number = parseFloat(getComputedStyle(GitFileRows.hunkActionOf(row) ?? document.body).paddingRight);
    const context: DOMRect = row.querySelector(".diff > div:nth-child(2)")?.getBoundingClientRect() ?? new DOMRect();
    const line: DOMRect = row.querySelector("button.line")?.getBoundingClientRect() ?? new DOMRect();
    row.querySelector<HTMLElement>("button.line:last-of-type")?.click();
    row.querySelector<HTMLElement>("button.removed-line")?.click();
    row.querySelector<HTMLElement>("button.added-line")?.click();
    await view.fixture.whenStable();
    const chosen: readonly unknown[] = [GitFileRows.hunkActionOf(row)?.textContent, GitFileRows.pressedOf(row), row.querySelector(".removed-line")?.classList.contains("chosen") ?? false];
    await rows.writeAsync(GitFileRows.hunkActionOf(row), writes);
    const cleared: readonly (string | null)[] = GitFileRows.pressedOf(row);
    await rows.writeAsync(GitFileRows.hunkActionOf(row), writes);
    view.find<HTMLElement>("nol-git-file-group:nth-of-type(2) li:has(.file) .expand").click();
    await view.untilAsync(() => view.all(".hunk-action").length === 2);
    const unstage: string | null = view.find("nol-git-file-group:nth-of-type(2) .hunk-action").textContent;
    view.find<HTMLElement>("nol-git-file-group:nth-of-type(2) button.added-line").click();
    await view.fixture.whenStable();
    const unstageLine: string | null = view.find("nol-git-file-group:nth-of-type(2) .hunk-action").textContent;
    await rows.writeAsync(view.find("nol-git-file-group:nth-of-type(2) .hunk-action"), writes);

    expect(whole).toEqual(["Stage hunk", ["false", "false"]]);
    expect(chosen).toEqual(["Stage 1 line", ["true", "false"], true]);
    expect(cleared).toEqual(["false", "false"]);
    expect([unstage, unstageLine]).toEqual(["Unstage hunk", "Unstage 1 line"]);
    expect([view.rem(hunk.right - button.right + padding), view.rem(line.left - context.left), view.rem(line.width - context.width), view.rem(button.top - hunk.top) >= 0,
      view.rem(hunk.bottom - button.bottom) >= 0]).toEqual([0.5, 0, 0, true, true]);
    expect(view.rem(hunk.left - diff.left)).toBeCloseTo(view.rem(context.left - diff.left));
    const folder: string = GitFixtures.folder;
    expect(view.context.callsOf("requestAsync").filter(t => t[0] === "git.stageLines" || t[0] === "git.unstageLines")).toEqual([
      ["git.stageLines", { folder, path: "docs/c.md", lines: [1], basedOn: "f1" }],
      ["git.stageLines", { folder, path: "docs/c.md", lines: [1, 2], basedOn: "f1" }],
      ["git.unstageLines", { folder, path: "src/b.ts", lines: [2], basedOn: "f1" }]
    ]);
  });

  it("ends a hunk's header text before its action in a narrow panel, ellipsized with the whole header in the kit's tooltip only while cut, and keeps the header in view while the code scrolls", async () => {
    const header: string = "namespace Sample.Inventory.Orders.Shipping.Labels.Printing";
    const full: string = `@@ -1,1 +1,2 @@ ${header}`;
    const group: string = "nol-git-file-group:nth-of-type(3)";
    const tolerance: number = 1 / 64;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.diff": GitFixtures.diffUnder("docs/c.md", header, new FixtureLine(LineKind.Context, "a"),
        new FixtureLine(LineKind.Added, "const label = new ShippingLabel(order.address, order.weight, order.carrier, order.service, order.reference);")).toJson()
    }, ".body", [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    view.element.style.width = "16rem";
    const name: HTMLElement = view.find(`${group} li:has(.file) .name`);
    view.find(`${group} li:has(.file) .expand`).click();
    await view.waitForAsync(`${group} .hunk-action`);
    const diff: HTMLElement = view.find(`${group} .diff`);
    const text: HTMLElement = view.find(`${group} .hunk-text`);

    const overflows: boolean = diff.scrollWidth > diff.clientWidth;
    const atStart: HunkGaps = view.hunkGapsOf(group);
    const start: number = text.getBoundingClientRect().left;
    AppearanceFixture.expectTruncates(text);
    const cut: readonly string[] = await view.tooltipsWhileHoveringAsync([text], full);
    const ellipsis: string = getComputedStyle(text).textOverflow;
    diff.scrollLeft = diff.scrollWidth;
    await view.untilAsync(() => diff.scrollLeft > 0);
    const scrolled: HunkGaps = view.hunkGapsOf(group);
    const moved: number = view.rem(Math.abs(text.getBoundingClientRect().left - start));
    await view.tooltipsWhileHoveringAsync([diff], "");
    view.element.style.width = "60rem";
    await view.untilAsync(() => text.scrollWidth <= text.clientWidth);
    const fitting: readonly string[] = await view.tooltipsWhileHoveringAsync([text, name], "docs/c.md");

    expect(overflows).toBe(true);
    expect([atStart, scrolled].flatMap(t => [t.gap >= 0.5 - tolerance, t.inset > 0, t.end >= 0])).toEqual([true, true, true, true, true, true]);
    expect(moved).toBeLessThan(0.125);
    expect([cut, ellipsis, fitting]).toEqual([[full], "ellipsis", ["docs/c.md"]]);
  });

  it("colors an open diff's code as the editor does, its signs plain and its lines on their added and removed backgrounds, reading only the open diff's lines", async () => {
    const read = vi.spyOn(TextMateTokenizer.prototype, "tokenizeLine");
    onTestFinished(() => read.mockRestore());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.diff": GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Context, "const a = 1;"), new FixtureLine(LineKind.Removed, "/* old"), new FixtureLine(LineKind.Added, "let b = 2;")).toJson()
    });
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(2) li:has(.file)");

    row.querySelector<HTMLElement>(".expand")?.click();
    await view.untilAsync(() => GitFileRows.codeLinesOf(row).length === 3 && GitFileRows.coloredOf(GitFileRows.codeLinesOf(row)[2] ?? row) !== "");
    const lines: readonly HTMLElement[] = GitFileRows.codeLinesOf(row);
    const signs: readonly (string | null)[] = lines.map(t => [...t.childNodes].find(u => u.nodeType === Node.TEXT_NODE)?.textContent ?? null);
    const kinds: readonly string[] = lines.map(t => ["removed-line", "added-line"].find(u => t.classList.contains(u)) ?? "");

    expect(lines.map(t => GitFileRows.coloredOf(t))).toEqual(["token-keyword:const", "token-comment:/* old", "token-keyword:let"]);
    expect([signs, lines.map(t => t.textContent)]).toEqual([[" ", "-", "+"], [" const a = 1;", "-/* old", "+let b = 2;"]]);
    expect(kinds).toEqual(["", "removed-line", "added-line"]);
    expect(new Set(read.mock.calls.map(t => t[0]))).toEqual(new Set(["const a = 1;", "/* old", "let b = 2;"]));
  });

  it("says it is reading, then why a diff couldn't be read, and reads an open diff again when the status moves", async () => {
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson() });
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.diff"], { ...GitFixtures.watching, "git.status": () => GitFixtures.status(entries, null, { fingerprint }).toJson() });
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(2) li:has(.file)");

    row.querySelector<HTMLElement>(".expand")?.click();
    await view.fixture.whenStable();
    const reading: string | undefined = GitFileRows.diffTextOf(row);
    await held.answerAsync("git.diff", GitFixtures.lost("The diff timed out."));
    await view.untilAsync(() => GitFileRows.diffTextOf(row) !== reading);
    const failed: string | undefined = GitFileRows.diffTextOf(row);
    fingerprint = "f2";
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await held.answerAsync("git.diff", GitFixtures.diff("other.ts", new FixtureLine(LineKind.Added, "x")).toJson());
    await view.untilAsync(() => GitFileRows.diffTextOf(row) !== failed);

    expect([reading, failed, GitFileRows.diffTextOf(row)]).toEqual(["Reading the diff…", "The diff timed out.", "Git shows no lines for this file."]);
    expect(view.requested("git.diff")).toEqual([
      { folder: GitFixtures.folder, scope: { kind: "Staged" } }, { folder: GitFixtures.folder, scope: { kind: "Staged" } }
    ]);
  });

  it("passes a diff read that fails other than as the window's failure to the error handler, without showing it as the diff's failure", async () => {
    const bug = new TypeError("Not a function.");
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson(), "git.diff": bug });
    const reported: Promise<unknown> = new Promise(resolve => vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(resolve));
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(2) li:has(.file)");

    row.querySelector<HTMLElement>(".expand")?.click();

    expect(await reported).toBe(bug);
    await view.fixture.whenStable();
    expect(row.querySelector(".diff")?.textContent).toBe("Reading the diff…");
  });

  it("keeps the newest status's diff when an older read answers after it", async () => {
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(entries).toJson() });
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.diff"], { ...GitFixtures.watching, "git.status": () => GitFixtures.status(entries, null, { fingerprint }).toJson() });
    const reads = vi.spyOn(view.state, "diffAsync");
    const builds: DiffRowBuilds = new DiffRowBuilds();
    onTestFinished(() => builds.restore());
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(2) li:has(.file)");

    row.querySelector<HTMLElement>(".expand")?.click();
    const older: (answer: JsonValue | Error) => void = await held.nextAsync("git.diff");
    fingerprint = "f2";
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    const newerBuilt: Promise<void> = builds.nextAsync();
    await held.answerAsync("git.diff", GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Added, "newer")).toJson());
    await newerBuilt;
    await view.fixture.whenStable();
    const newer: readonly string[] = GitFileRows.diffLinesOf(row);
    const olderBuilt: Promise<void> = builds.nextAsync();
    older(GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Added, "older")).toJson());
    await olderBuilt;
    await view.fixture.whenStable();

    expect([reads.mock.calls.length, newer, GitFileRows.diffLinesOf(row)]).toEqual([2, ["@@ -1,1 +1,2 @@Unstage hunk", "+newer"], ["@@ -1,1 +1,2 @@Unstage hunk", "+newer"]]);
  });
});
