/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import type { ComponentFixture } from "@angular/core/testing";
import "@noldova/context.core";
import { FileState, GitFileTexts, type StatusEntry } from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitViewPhase } from "../../../../src/app/enums/git-view-phase.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { IdlePage } from "../../../fixtures/idle-page.fixture.ts";

describe("GitViewComponent behind a document", () => {
  it("keeps the Git view as it was, its rows, a closed folder and, until the diff takes it, the focus of the row opened over the app's document, while a diff opens over it, another replaces it, and the app's document comes back", async () => {
    const inFront: WritableSignal<boolean> = signal(true);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified),
        GitFixtures.entry("src/b.ts", FileState.Unmodified, FileState.Modified), GitFixtures.entry("lib/c.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.fileTexts": new GitFileTexts("src/a.ts", "one\n", "two\n", false, false).toJson()
    }, ".body", [], inFront);
    view.context.allow("openDocument");
    document.body.append(view.element);
    view.folderRow("lib").click();
    await view.untilAsync(() => view.folderRow("lib").getAttribute("aria-expanded") === "false");
    const rows: readonly Element[] = view.all(".files > li");
    const added: string[] = [];
    const observer: MutationObserver = new MutationObserver(records => added.push(...records.flatMap(t => [...t.addedNodes]).filter(t => t instanceof HTMLElement).map(t => t.className)));
    observer.observe(view.element, { childList: true, subtree: true });

    const focused: boolean[] = [await view.leaveForDiffAsync("a.ts", inFront)];
    const first: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    await first.whenStable();
    focused.push(await view.leaveForDiffAsync("b.ts", inFront));
    first.destroy();
    const second: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    second.destroy();
    inFront.set(true);
    view.folder.set(GitFixtures.folder);
    await view.fixture.whenStable();
    observer.disconnect();

    expect([added.filter(t => /empty|loading/u.test(t)), view.state.phase(), view.all(".files > li").every((t, i) => t === rows[i]), view.all(".files > li").length === rows.length,
      view.folderRow("lib").getAttribute("aria-expanded"), focused, GitFolder.folder()])
      .toEqual([[], GitViewPhase.Ready, true, true, "false", [true, true], GitFixtures.folder]);
  });

  it.each<[string, string | null]>([["no folder", null], ["another folder", "/work/other"]])("keeps the opened list of changes whole, and a typed commit message, while a diff opens and another replaces it, in an app that gives %s once its document leaves the front", async (_name, meanwhile) => {
    const paths: readonly string[] = Array.from({ length: 15 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(paths.map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson(),
      "git.fileTexts": new GitFileTexts("f00.ts", "one\n", "two\n", false, false).toJson()
    });
    view.context.allow("openDocument");
    document.body.append(view.element);
    view.find(".more").click();
    await view.untilAsync(() => view.all(".file").length === paths.length);
    view.state.message.set("Say what the site is");
    const rows: readonly Element[] = view.all(".file");
    const isKept = (): boolean => view.all(".file").length === rows.length && view.all(".file").every((t, i) => t === rows[i]);
    const leaves: WritableSignal<boolean> = signal(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await view.leaveForDiffAsync("f12.ts", leaves, meanwhile);
    const kept: boolean[] = [isKept()];
    const first: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    kept.push(isKept());
    await view.leaveForDiffAsync("f03.ts", leaves, meanwhile);
    first.destroy();
    await view.fixture.whenStable();
    kept.push(isKept());
    const second: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    onTestFinished(() => second.destroy());
    await view.state.refreshAsync();
    await view.fixture.whenStable();
    kept.push(isKept());

    expect([kept, view.state.message()]).toEqual([[true, true, true, true], "Say what the site is"]);
  });

  it("has the languages of its listed files prepared while the page is idle, also of a file that is listed later", async () => {
    const page: IdlePage = IdlePage.start();
    let entries: readonly StatusEntry[] = [GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified),
      GitFixtures.entry("b.py", FileState.Modified, FileState.Unmodified)];
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => GitFixtures.status(entries).toJson() });

    await page.untilPreparedAsync(2);
    const first: ReadonlySet<string> = new Set(page.prepared);
    entries = [...entries, GitFixtures.entry("c.json", FileState.Unmodified, FileState.Untracked)];
    await view.state.refreshAsync();
    await page.untilPreparedAsync(3);

    expect([first, page.prepared.at(-1)]).toEqual([new Set(["typescript", "python"]), "json"]);
  });

  it("shows No folder once the last Git document closes while the app's document stays away, and for an app's document in front that has no folder while a Git document is open", async () => {
    const inFront: WritableSignal<boolean> = signal(true);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() }, ".body", [], inFront);
    const noFolder: readonly string[] = ["folder_off", "No folder", "Open a folder to see its Git state."];

    inFront.set(false);
    view.folder.set(null);
    const active: WritableSignal<boolean> = signal(true);
    const releaseFirst: () => void = GitFolder.follow(signal(GitFixtures.folder), active);
    active.set(false);
    await view.fixture.whenStable();
    const behind: string | null = GitFolder.folder();
    releaseFirst();
    await view.waitForAsync(".empty-icon");
    const closed: readonly string[] = view.texts(".empty-icon, .heading, .text");
    inFront.set(true);
    view.folder.set(GitFixtures.folder);
    await view.waitForAsync(".body");
    onTestFinished(GitFolder.follow(signal(GitFixtures.folder), signal(false)));
    view.folder.set(null);
    await view.waitForAsync(".empty-icon");

    expect([behind, closed, view.texts(".empty-icon, .heading, .text")]).toEqual([GitFixtures.folder, noFolder, noFolder]);
  });

  it("shows No folder once a diff opened again while it was open closes with the app's document away, since opening it again brings no new document", async () => {
    const inFront: WritableSignal<boolean> = signal(true);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)]).toJson(),
      "git.fileTexts": new GitFileTexts("src/a.ts", "one\n", "two\n", false, false).toJson()
    }, ".body", [], inFront);
    view.context.allow("openDocument");
    document.body.append(view.element);
    await view.leaveForDiffAsync("a.ts", inFront);
    const diff: ComponentFixture<GitDiffDocumentComponent> = await view.openDiffAsync();
    view.context.answer("documentGroupOf", () => signal("group-1"));
    view.fileName("a.ts").click();
    await view.fixture.whenStable();
    const open: readonly unknown[] = [view.context.callsOf("openDocument").length, GitFolder.folder()];
    diff.destroy();
    await view.waitForAsync(".empty-icon");

    expect([open, GitFolder.folder(), view.texts(".heading")]).toEqual([[2, GitFixtures.folder], null, ["No folder"]]);
  });
});
