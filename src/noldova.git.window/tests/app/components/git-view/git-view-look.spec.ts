/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  ConflictKind, FailureCode, FileState, GitBranches, GitCode, GitCommitSigning, GitFailure, GitJournalEntry, GitOperation, GitRemote, GitRepositoryScan, LineCounts, LineKind, OperationKind, RemoteTransport,
  ScanEnd, SigningFormat, StatusUpstream, UndoMode
} from "@noldova/git.protocol";
import { ApplicationRef, computed } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { WindowPartTokens } from "@noldova/desktop.window";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import type {} from "@vitest/browser-playwright";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { GitViewComponent } from "../../../../src/app/components/git-view/git-view.component.ts";
import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { GitViewPhase } from "../../../../src/app/enums/git-view-phase.ts";
import { GitRunningUndo } from "../../../../src/app/models/git-running-undo.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { GitShownFailure } from "../../../../src/app/services/git-shown-failure.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { GitLayout } from "../../../fixtures/git-layout.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitViewComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const rem = (pixels: number): number => Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  const box = (element: Element | null): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
  const loadedAsync = (view: GitViewFixture, group: Element): Promise<void> =>
    view.untilAsync(() => (group.querySelector(".diff")?.textContent ?? "Reading the diff…") !== "Reading the diff…");
  const status = GitFixtures.status([
    GitFixtures.entry("src/app/app-adapter.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    GitFixtures.entry("src/models/sample-model.ts", FileState.Modified, FileState.Unmodified, new LineCounts(38, 9)),
    GitFixtures.entry("src/Example.Project.Core/src/resources.ts", FileState.Unmodified, FileState.Modified, new LineCounts(2, 0)),
    GitFixtures.entry("documents/ARCHITECTURE.md", FileState.Unmodified, FileState.Modified, new LineCounts(4, 1)),
    GitFixtures.entry("src/enums/sample-run-failure-kind.ts", FileState.Untracked, FileState.Untracked, new LineCounts(9, 0))
  ], new StatusUpstream("origin/sample/1234-branch", 2, 0, false), {
    branch: "sample/1234-branch",
    operation: new GitOperation(OperationKind.Merge, "main", "Merge branch 'main' into sample/1234-branch"),
    remote: new GitRemote("nas", "nas.home", "notes", RemoteTransport.Ssh)
  });
  const diff = GitFixtures.diff("src/Example.Project.Core/src/resources.ts", new FixtureLine(LineKind.Context, "  public static formatSampleServerRunFailed("),
    new FixtureLine(LineKind.Added, "    if (failure.kind === SampleRunFailureKind.Untrusted)"), new FixtureLine(LineKind.Removed, "      return `${failure.server} refused`;"));

  const resolve = (color: string): string => {
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const resolved: string = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  };

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      try {
        await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
      }
      finally {
        AppearanceFixture.reset();
      }
    }
  });

  it.each(AppearanceFixture.modes)("puts the kit's spinner at the body's insets while a folder's status is read, where the branch card starts once read, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const answers: Readonly<Record<string, JsonValue>> = { ...GitFixtures.watching, "git.status": status.toJson() };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    view.element.style.width = "25rem";
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.status"], answers);
    view.folder.set("/work/other");
    await view.waitForAsync(".loading > nol-spinner:not(.nol-reveal-pending)");
    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-reading-${mode}.png` });
    const spinner: DOMRect = box(view.find(".loading > nol-spinner"));
    const element: DOMRect = box(view.element);

    await held.answerAsync("git.status", answers["git.status"] ?? null);
    await view.waitForAsync("nol-git-branch-card");
    const card: DOMRect = box(view.find("nol-git-branch-card"));

    expect([rem(spinner.left - element.left), rem(spinner.top - element.top), rem(spinner.width), rem(spinner.left - card.left), rem(spinner.top - card.top)])
      .toEqual([RightEdge.contentInset(), 0.75, 1, 0, 0]);
  });

  it.each(AppearanceFixture.modes)("lays out the cards, rows and inline diff in a 25rem dock, with the commit card at its foot, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.diff": diff.toJson() });
    view.state.fileLayout.set(GitFileLayout.List);
    await view.fixture.whenStable();
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    const changes: HTMLElement = view.find("nol-git-file-group:nth-of-type(3)");
    changes.querySelector<HTMLElement>(".expand")?.click();
    await loadedAsync(view, changes);
    await view.fixture.whenStable();

    const frame: DOMRect = box(view.element);
    const cards: readonly DOMRect[] = [...view.find(".body").children].filter(t => t.localName !== "p").map(t => box(t));
    const card: DOMRect = cards[0] ?? new DOMRect();
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) .file");
    const changesBox: DOMRect = box(changes);

    expect([rem(card.left - frame.left), rem(card.top - frame.top), rem(card.width)])
      .toEqual([RightEdge.contentInset(), 0.75, 25 - 2 * RightEdge.contentInset()]);
    expect(cards.slice(1, -1).map((t, i) => rem(t.top - (cards[i]?.bottom ?? 0)))).toEqual(cards.slice(1, -1).map(() => 0.75));
    expect(cards.map(t => rem(t.width))).toEqual(cards.map(() => 25 - 2 * RightEdge.contentInset()));
    const header: DOMRect = box(changes.querySelector("nol-section-header"));
    expect([rem(header.height), rem(header.left - box(row).left), rem(header.right - box(row).right)]).toEqual([1.5, 0, 0]);
    expect(rem(box(row).height)).toBe(1.5);
    expect([rem(box(row.querySelector("nol-file-badge")).left - changesBox.left), rem(changesBox.left - box(row).left), rem(box(row).right - changesBox.right)]).toEqual([0, 0.5, 0.5]);
    expect(RightEdge.missesOf(view.element, RightEdge.insideOf(view.element, RightEdge.contentInset()),
      ["nol-git-file-group:nth-of-type(3) .move-all", "nol-git-file-group:nth-of-type(3) .file .move", ".commit"])).toEqual([]);
    expect(RightEdge.missesOf(view.element, RightEdge.insideOf(view.element, RightEdge.contentInset()), ["nol-git-file-group:nth-of-type(1) .file .state",
      "nol-git-file-group:nth-of-type(2) .file .state", "nol-git-file-group:nth-of-type(3) li:nth-child(2) .file .state"])).toEqual([]);
    expect(RightEdge.missesOf(changes, RightEdge.insideOf(changes.querySelector(".diff") ?? changes, 0.5), [".hunk-action"])).toEqual([]);
    expect(rem(box(row.querySelector(".move")).right - box(row.querySelector(".state")).right)).toBeGreaterThan(0);
    expect([rem(box(row.querySelector(".move")).left - box(row.querySelector(".discard")).right), rem(box(row.querySelector(".discard")).left - box(row.querySelector(".expand")).right)])
      .toEqual([0.375, 0.375]);
    expect([rem(box(changes.querySelector(".diff > div")).height), getComputedStyle(changes.querySelector(".diff") ?? view.element).fontSize]).toEqual([1.125, "12px"]);
    expect(rem(box(view.find(".field")).height)).toBeGreaterThanOrEqual(4.25);
    const commitCard: HTMLElement = view.find<HTMLElement>("nol-git-commit-card");
    const commitBox: DOMRect = box(commitCard);
    const commit: DOMRect = box(view.find(".commit"));
    expect([rem(commitBox.right - commit.right), rem(box(view.find(".body")).bottom - commitBox.bottom)]).toEqual([0, 0.75]);
    expect(rem(box(view.find("nol-git-branch-card .line")).height)).toBe(1.5);
    const pull: DOMRect = box(view.find("nol-git-branch-card .pull"));
    expect([rem(pull.height), rem(box(view.find("nol-git-branch-card .push")).left - pull.right)]).toEqual([1.5, 0.5]);
    const plain: HTMLElement = view.find<HTMLElement>(".plain");
    const plainBox: DOMRect = box(plain);
    const plainIcon: DOMRect = box(plain.querySelector(".material-symbols-rounded"));
    const plainText: Element | null = plain.querySelector(".plain-text");
    expect([rem(plainIcon.left - plainBox.left - plain.clientLeft), rem(box(plainText).left - plainIcon.right), rem(box(plainText).top - plainBox.top - plain.clientTop)])
      .toEqual([0.625, 0.5, 0.5]);
    expect(getComputedStyle(plainText ?? plain).fontSize).toBe("12px");

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("hides a file row's counts and letter while it is focused or hovered, its name keeping its place "
    + "and its actions on the row's fill, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
      view.state.fileLayout.set(GitFileLayout.List);
      await view.fixture.whenStable();
      view.element.style.width = "25rem";
      const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) .file");
      const looks = (): readonly unknown[] => [rem(box(row.querySelector(".path")).left), GitFileRows.detailsShownOf(row)];
      const start: number = rem(box(row.querySelector(".path")).left);
      const rest: readonly unknown[] = looks();

      await userEvent.keyboard("{Shift}");
      row.querySelector<HTMLElement>(".name")?.focus();
      await view.fixture.whenStable();
      const focused: readonly unknown[] = looks();
      const focusedFill: string = getComputedStyle(row.querySelector(".actions") ?? row).backgroundColor;
      row.querySelector<HTMLElement>(".name")?.blur();
      await PointerFixture.hoverAsync(row);
      const hovered: readonly unknown[] = looks();
      const actions: HTMLElement = row.querySelector<HTMLElement>(".actions") ?? row;

      expect([rest, focused, hovered]).toEqual([[start, [true, true]], [start, [false, false]], [start, [false, false]]]);
      expect([getComputedStyle(actions).display, getComputedStyle(actions).backgroundColor, focusedFill]).toEqual(["flex", resolve("var(--nol-hover)"), resolve("var(--nol-hover)")]);
      expect(RightEdge.missesOf(row, RightEdge.insideOf(view.element, RightEdge.contentInset()), [".move"])).toEqual([]);
    });

  it.each(AppearanceFixture.modes)("ends the amend row with the signing note in the kit's muted label type, at the card's edge and centred on the box, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": status.toJson(), "git.commitSigning": new GitCommitSigning(true, SigningFormat.Ssh).toJson()
    });
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.waitForAsync(".signing");
    await view.fixture.whenStable();

    const note: HTMLElement = view.find<HTMLElement>(".signing");
    const noteBox: DOMRect = box(note);
    const label: DOMRect = box(view.find(".amend"));
    const check: DOMRect = box(view.find(".amend input"));
    const card: DOMRect = box(view.find("nol-git-commit-card"));
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.fontSize = "var(--nol-text-label)";
    document.body.append(probe);
    const labelSize: string = getComputedStyle(probe).fontSize;
    probe.remove();

    expect([rem(card.right - noteBox.right), rem(noteBox.left - label.right), rem(noteBox.top + noteBox.height / 2 - check.top - check.height / 2)]).toEqual([0, 0.5, 0]);
    expect([rem(check.left - card.left), rem(noteBox.height) < 1.5, note.getClientRects().length]).toEqual([0, true, 1]);
    expect([getComputedStyle(note).color, getComputedStyle(note).fontSize]).toEqual([resolve("var(--nol-text-muted)"), labelSize]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-signing-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("drops the branch menu over the cards inside the card's insets in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const branches: GitBranches = GitFixtures.branches("sample/1234-branch", ["sample/1234-branch", "main"], ["origin/main", "origin/sample/4321-long-branch"]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.branches": branches.toJson() });
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.clickAsync("nol-git-branch-card .name");
    await view.waitForAsync(".menu [role=option]");
    await view.fixture.whenStable();

    const branchCard: HTMLElement = view.find<HTMLElement>("nol-git-branch-card");
    const card: DOMRect = box(branchCard);
    const menu: DOMRect = box(view.find(".menu"));
    expect([rem(menu.left - card.left - branchCard.clientLeft), rem(card.right - branchCard.clientLeft - menu.right), rem(menu.top - card.top - branchCard.clientTop)])
      .toEqual([0.25, 0.25, 2.375]);
    expect(new Set(view.all(".menu .item").map(t => rem(box(t).height))).size).toBe(1);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-branch-menu-${mode}.png` });

    view.find(".filter").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await view.fixture.whenStable();
    const paint = (element: HTMLElement): readonly string[] => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color, getComputedStyle(element).cursor];
    const active: HTMLElement = view.find(".menu .item.active");
    const current: HTMLElement = view.find(".menu .item.current");
    const other: HTMLElement = view.find(".menu .item:not(.active):not(.current)");
    expect(view.texts(".menu .item.active .title, .menu .item.current .title")).toEqual(["sample/1234-branch", "main"]);
    expect([paint(active), paint(current)]).toEqual([
      [resolve("var(--nol-list-active)"), resolve("var(--nol-list-active-text)"), "pointer"], [resolve("var(--nol-list-active)"), resolve("var(--nol-list-active-text)"), "pointer"]
    ]);
    expect([resolve("var(--nol-list-active)") === resolve("var(--nol-hover)"), paint(other)[2]]).toEqual([false, "pointer"]);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-branch-menu-active-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("offers to publish a branch with no upstream at the card's insets, above its conflicts, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const unpublished = GitFixtures.status(status.entries, null, { branch: "sample/1234-branch", operation: status.operation, remote: status.remote });
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": unpublished.toJson() });
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.fixture.whenStable();

    const branchCard: HTMLElement = view.find<HTMLElement>("nol-git-branch-card");
    const card: DOMRect = box(branchCard);
    const publish: DOMRect = box(view.find("nol-git-branch-card .push"));
    const upstream: DOMRect = box(view.find("nol-git-branch-card .upstream span"));
    const recent: DOMRect = box(view.find("nol-git-branch-card .recent-actions .recent"));
    expect([view.find("nol-git-branch-card .push").getAttribute("aria-label"), ...view.texts("nol-git-branch-card .upstream span")]).toEqual(["Publish branch", "No upstream yet"]);
    expect([rem(publish.height), rem(publish.width), rem(card.right - branchCard.clientLeft - publish.right), rem(upstream.left - card.left - branchCard.clientLeft)])
      .toEqual([rem(recent.height), rem(recent.width), 0.625, 0.625]);
    expect(rem(box(view.find("nol-git-file-group:nth-of-type(1) .file")).height)).toBe(1.5);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-no-upstream-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("ends the discard's undo banner with Undo and Dismiss at the banner's insets, a gap apart, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    view.state.discarded.set(new GitJournalEntry("7", "git.discard", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Checkpoint, null, null, "c-1", ["src/b.ts"]));
    await view.fixture.whenStable();

    const banner: HTMLElement = view.find(".discarded");
    const bannerBox: DOMRect = box(banner);
    const undo: DOMRect = box(view.find(".discarded .undo"));
    const dismiss: DOMRect = box(view.find(".discarded .dismiss"));
    const text: DOMRect = box(view.find(".discarded .banner-text"));
    const icon: DOMRect = box(view.find(".discarded .banner-icon"));
    expect([rem(dismiss.left - undo.right), rem(bannerBox.right - banner.clientLeft - dismiss.right), rem(undo.left - text.right), rem(text.left - icon.right)])
      .toEqual([0.5, 0.625, 0.5, 0.5]);
    expect(rem(undo.height)).toBe(rem(dismiss.height));

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-discarded-${mode}.png` });
    await KitIcon.expectNeutralAsync(view.element, ".discarded .banner-icon");
  });

  it.each(AppearanceFixture.modes)("shows a cherry-pick with nothing left to commit whole, Skip its one filled button, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const operation: GitOperation = new GitOperation(OperationKind.CherryPick, "c".repeat(40), "Read the notes once");
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { operation }).toJson() });
    view.element.style.width = "25rem";
    await view.fixture.whenStable();
    const buttons: readonly HTMLElement[] = view.all(".banner .banner-action, .commit").filter(t => t instanceof HTMLButtonElement && !t.disabled);

    expect(buttons.filter(t => !t.classList.contains("nol-button-secondary")).map(t => t.textContent.trim())).toEqual(["Skip this commit"]);
    expect([".banner .muted", ".hint"].map(t => view.find(t)).filter(t => t.scrollWidth > t.clientWidth && t.clientWidth > 0)).toEqual([]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-emptied-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows a running undo's banner with its spinning icon, its text and Cancel at the banner's inset, a gap apart, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    view.state.undoing.set(new GitRunningUndo("u1", false));
    await view.fixture.whenStable();

    const banner: HTMLElement = view.find(".undoing");
    const cancel: DOMRect = box(view.find(".undoing .cancel-undo"));
    const text: DOMRect = box(view.find(".undoing .banner-text"));
    const icon: HTMLElement = view.find(".undoing .banner-icon");
    expect([rem(box(banner).right - banner.clientLeft - cancel.right), rem(cancel.left - text.right), rem(text.left - box(icon).right), getComputedStyle(icon).animationName.endsWith("spin"),
      getComputedStyle(icon).animationDuration, getComputedStyle(icon).animationTimingFunction]).toEqual([0.625, 0.5, 0.5, true, "1s", "steps(20)"]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-undoing-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("ends the Changes title row with the Undo menu's button, its glyph the content padding"
    + " inside the panel, centred on the row a gap after the branch, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    GitViewOptions.showsBranch.set(false);
    onTestFinished(() => GitViewOptions.showsBranch.set(true));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    await view.fixture.whenStable();

    const title: DOMRect = box(view.find(".title"));
    const branch: DOMRect = box(view.find(".title-branch"));
    const recent: DOMRect = box(view.find(".title-undo .recent"));
    expect(RightEdge.missesOf(view.element, RightEdge.insideOf(view.element, RightEdge.contentInset()), [".title-undo .recent"])).toEqual([]);
    expect([rem(recent.left - branch.right), rem(recent.top + recent.height / 2 - title.top - title.height / 2)]).toEqual([0.5, 0]);
    expect(rem(title.height)).toBe(rem(recent.height));

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-title-undo-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("puts the Undo menu's button after the branch card's branch menu, the same height on the same centre line, a gap after it, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    await view.fixture.whenStable();

    const menu: DOMRect = box(view.find("nol-git-branch-card .name"));
    const recent: HTMLElement = view.find("nol-git-branch-card .recent-actions .recent");
    const button: DOMRect = box(recent);
    expect([rem(button.left - menu.right), rem(button.height), rem(button.top + button.height / 2 - menu.top - menu.height / 2)]).toEqual([0.5, rem(menu.height), 0]);
    expect([recent.getAttribute("aria-label"), view.all(".body > .title").length]).toEqual(["Recent actions", 0]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-card-undo-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("ends a failed read's alert with its only action, Dismiss, a gap after the text and at the banner's inset, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    view.state.failure.set(new GitShownFailure("The index is locked."));
    await view.fixture.whenStable();

    const banner: HTMLElement = view.find("[role=alert]");
    const dismiss: DOMRect = box(view.find("[role=alert] .banner-action"));
    const text: DOMRect = box(view.find("[role=alert] .banner-text"));
    expect([view.texts("[role=alert] .banner-action"), rem(box(banner).right - banner.clientLeft - dismiss.right), rem(dismiss.left - text.right)]).toEqual([["Dismiss"], 0.625, 0.5]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-failure-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("starts Show details at the heading's edge where the failure says no more than the heading, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Unavailable, null, GitFailure.readFailedMessage, null, "c1") },
      ".empty");
    view.element.style.width = "25rem";
    await view.fixture.whenStable();

    const [heading, details]: readonly DOMRect[] = [".heading", ".show-details"].map(t => box(view.find(t)));
    expect([rem((details?.left ?? 0) - (heading?.left ?? 1)), rem((details?.top ?? 0) - (heading?.bottom ?? 0))]).toEqual([0, 0.5]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-failed-heading-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("puts Show details between a failure's text and Dismiss, a gap apart and level with it, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "25rem";
    view.state.failure.set(new GitShownFailure("Git couldn't read the repository.", GitFixtures.folder, "c1"));
    await view.fixture.whenStable();

    const [text, details, dismiss]: readonly DOMRect[] = [".banner-text", ".show-details", ".banner-action"].map(t => box(view.find(`[role=alert] ${t}`)));
    expect([rem((details?.left ?? 0) - (text?.right ?? 0)), rem((dismiss?.left ?? 0) - (details?.right ?? 0))]).toEqual([0.5, 0.5]);
    expect(rem((details?.top ?? 0) + (details?.height ?? 0) / 2)).toBe(rem((dismiss?.top ?? 1) + (dismiss?.height ?? 0) / 2));

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-failure-details-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("lays the operation's actions in a row under its text, from the text's start, Resolve conflicts first and Abort last, a gap apart and the same height, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });
    view.element.style.width = "40rem";
    await view.fixture.whenStable();

    const banner: HTMLElement = view.find(".banner .abort-operation").closest<HTMLElement>(".banner") ?? view.element;
    const actions: readonly DOMRect[] = [...banner.querySelectorAll(".operation-actions .banner-action")].map(t => box(t));
    const text: DOMRect = box(banner.querySelector(".banner-text"));
    const muted: DOMRect = box(banner.querySelector(".muted"));
    const last: DOMRect = actions[actions.length - 1] ?? new DOMRect();
    expect(view.texts(".banner .operation-actions .banner-action")).toEqual(["Resolve conflicts", "Commit the merge", "Abort merge"]);
    expect([rem((actions[0] ?? last).left - text.left), ...actions.slice(1).map((t, i) => rem(t.left - (actions[i] ?? t).right))]).toEqual([0, 0.5, 0.5]);
    expect([new Set(actions.map(t => rem(t.top))).size, new Set(actions.map(t => rem(t.height))).size, muted.bottom < last.top, last.right <= text.right]).toEqual([1, 1, true, true]);
    expect(rem(box(banner).bottom - banner.clientTop - last.bottom)).toBe(rem(parseFloat(getComputedStyle(banner).paddingBottom)));

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-resolve-conflicts-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("wraps a rebase's Continue, Skip and Abort inside the text's width, each row from the text's start, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const stopped = GitFixtures.status([], null, { branch: "sample/1234-branch", operation: new GitOperation(OperationKind.Rebase, "c".repeat(40), "Add the sample model") });
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": stopped.toJson() });
    view.element.style.width = "16rem";
    await view.fixture.whenStable();

    const text: DOMRect = box(view.find(".banner .banner-text"));
    const actions: readonly DOMRect[] = view.all(".banner .operation-actions .banner-action").map(t => box(t));
    const rows: readonly number[] = [...new Set(actions.map(t => rem(t.top)))];
    const starts: readonly number[] = rows.map(top => Math.min(...actions.filter(t => rem(t.top) === top).map(t => t.left)));
    expect(view.texts(".banner .operation-actions .banner-action")).toEqual(["Continue the rebase", "Skip this commit", "Abort rebase"]);
    expect([rows.length > 1, starts.map(t => rem(t - text.left)), actions.every(t => t.right <= text.right)]).toEqual([true, rows.map(() => 0), true]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-rebase-stop-${mode}.png` });
  });

  it("keeps the cards, rows and inline diff in place in forced colours, with their borders, signed diff lines, a Highlight outline on the open row and branch, and a Highlight fill on the active option",
    async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
      AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
      const branches: GitBranches = GitFixtures.branches("sample/1234-branch", ["sample/1234-branch", "main"], ["origin/main"]);
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.diff": diff.toJson(), "git.branches": branches.toJson() });
      view.state.fileLayout.set(GitFileLayout.List);
      await view.fixture.whenStable();
      view.element.style.width = "25rem";
      view.element.style.height = "40rem";
      const changes: HTMLElement = view.find("nol-git-file-group:nth-of-type(3)");
      changes.querySelector<HTMLElement>(".expand")?.click();
      await loadedAsync(view, changes);
      await view.fixture.whenStable();

      const frame: DOMRect = box(view.element);
      const card: DOMRect = box(view.find(".body").firstElementChild);
      const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) .file");
      const highlight: string = resolve("Highlight");
      const outlineOf = (element: Element | null): readonly string[] => {
        const style: CSSStyleDeclaration = getComputedStyle(element ?? view.element);
        return [style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset];
      };
      expect([rem(card.left - frame.left), rem(card.top - frame.top), rem(card.width)])
        .toEqual([RightEdge.contentInset(), 0.75, 25 - 2 * RightEdge.contentInset()]);
      expect([rem(box(changes.querySelector("nol-section-header")).height), rem(box(row).height), rem(box(changes.querySelector(".diff > div")).height)]).toEqual([1.5, 1.5, 1.125]);
      expect(rem(box(row.querySelector("nol-file-badge")).left - box(changes).left)).toBe(0);
      expect([getComputedStyle(view.find("nol-git-branch-card")).borderTopStyle, getComputedStyle(view.find("nol-git-file-group .diff")).borderTopStyle])
        .toEqual(["solid", "solid"]);
      expect([changes.querySelector(".added-line")?.textContent?.startsWith("+"), changes.querySelector(".removed-line")?.textContent?.startsWith("-")]).toEqual([true, true]);
      expect(outlineOf(row)).toEqual(["dashed", "1px", highlight, "-1px"]);
      const item: DOMRect = box(row.closest("li"));
      expect([box(row).left, box(row).top, box(row).width]).toEqual([item.left, item.top, item.width]);

      await view.clickAsync("nol-git-branch-card .name");
      await view.waitForAsync(".menu [role=option]");
      await view.fixture.whenStable();
      const branchCard: HTMLElement = view.find<HTMLElement>("nol-git-branch-card");
      const menu: DOMRect = box(view.find(".menu"));
      expect([rem(menu.left - box(branchCard).left - branchCard.clientLeft), rem(box(branchCard).right - branchCard.clientLeft - menu.right)]).toEqual([0.25, 0.25]);
      const activeStyle: CSSStyleDeclaration = getComputedStyle(view.find(".menu .item.active"));
      expect([outlineOf(view.find("nol-git-branch-card .name")), activeStyle.backgroundColor, activeStyle.color, activeStyle.forcedColorAdjust])
        .toEqual([["dashed", "1px", highlight, "-1px"], highlight, resolve("HighlightText"), "none"]);

      await page.screenshot({ element: view.element, path: `${screenshots}/git-view-forced.png` });

      await userEvent.keyboard("{Escape}");
      await view.fixture.whenStable();
      const trigger: HTMLElement = view.find<HTMLElement>("nol-git-branch-card .name");
      await PointerFixture.hoverAsync(trigger);
      expect([view.all(".menu").length, document.activeElement === trigger, trigger.matches(":hover:focus-visible")]).toEqual([0, true, true]);
      expect(outlineOf(trigger)).toEqual(["solid", "2px", highlight, "-1px"]);
    });

  it.each(AppearanceFixture.modes.flatMap(mode => ["unfollowed", "status-old"].map(notice => [notice, mode] as const)))("sets the %s notice's icon, text and Check again on the banner's insets, under the branch card, in %s mode", async (name, mode) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), ...name === "unfollowed" ? { "git.watch": GitFixtures.lost("The folder has too many files to watch.") } : {} });
    await view.untilAsync(() => view.state.phase() === GitViewPhase.Ready);
    if (name === "status-old")
      view.context.raiseEvent("git.statusStopped", { folder: GitFixtures.folder });
    await view.waitForAsync(".banner[role=status]");
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.fixture.whenStable();

    const notice: HTMLElement = view.find<HTMLElement>(".banner[role=status]");
    const noticeBox: DOMRect = box(notice);
    const icon: DOMRect = box(notice.querySelector(".banner-icon"));
    const text: DOMRect = box(notice.querySelector(".banner-text"));
    const action: DOMRect = box(notice.querySelector(".banner-action"));
    expect([rem(noticeBox.width), rem(noticeBox.top - box(view.find("nol-git-branch-card")).bottom)]).toEqual([25 - 2 * RightEdge.contentInset(), 0.75]);
    expect([rem(icon.left - noticeBox.left - notice.clientLeft), rem(text.left - icon.right), rem(action.left - text.right), rem(noticeBox.right - notice.clientLeft - action.right)])
      .toEqual([0.625, 0.5, 0.5, 0.625]);
    expect(getComputedStyle(notice.querySelector(".banner-icon") ?? notice).color).toBe(resolve("var(--nol-warning)"));

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-${name}-${mode}.png` });
  });

  const emptyStates = [
    ["not-repository", GitFixtures.failure(FailureCode.NotRepository), "Not a Git repository"],
    ["folder-unreadable", GitFixtures.failure(FailureCode.Unavailable, GitCode.FolderUnreadable), "Can't read this folder"],
    ["git-missing", GitFixtures.failure(FailureCode.Unavailable, GitCode.GitMissing), "Git isn't installed"],
    ["too-old", GitFixtures.failure(FailureCode.Unavailable, GitCode.GitTooOld, "Git is too old.", "2.34.1"), "Git 2.34.1 is too old"],
    ["failed", GitFixtures.failure(FailureCode.Git, null, "The repository's configuration can't be read.", null, "c1"), Resources.failedHeading]
  ] as const;

  it.each(emptyStates.flatMap(([name, failure, heading]) => AppearanceFixture.modes.map(mode => [name, mode, failure, heading] as const)))("draws the %s state's icon, heading and text on one edge in %s mode", async (name, mode, failure, heading) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": failure, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson() },
      ".empty");
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.fixture.whenStable();

    const edges: readonly number[] = view.all(".empty-icon, .heading, .text").map(t => rem(box(t).left));
    expect(view.texts(".heading")).toEqual([heading]);
    expect(getComputedStyle(view.find(".empty-icon")).color).toBe(AppearanceFixture.readColor(DefaultTheme.theme, mode, "icon-color"));
    expect([rem(box(view.find(".empty-icon")).width), new Set(edges).size, getComputedStyle(view.find(".heading")).fontSize, getComputedStyle(view.find(".text")).fontSize])
      .toEqual([1.25, 1, "13px", "13px"]);

    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-${name}-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("draws the not-repository state's Initialize repository under its text, on the text's edge, one row gap below it, and Open the repositories found… after it inside the view, wrapping under it in a narrow one, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, ["/work/project/api"]).toJson() }, ".empty");
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
    await Wait.until(() => dialogs().length === 1);
    TestBed.inject(ApplicationRef).tick();
    dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
    await Wait.until(() => dialogs().length === 0);
    await view.untilAsync(() => view.all(".open-found").length === 1);
    await view.fixture.whenStable();

    const text: DOMRect = box(view.find(".text"));
    const init: DOMRect = box(view.find(".init-here"));
    const gap: number = parseFloat(getComputedStyle(view.find(".empty")).rowGap);
    const between: number = parseFloat(getComputedStyle(view.find(".empty .actions")).rowGap);
    const fits: boolean = [init, box(view.find(".open-found"))].every(t => t.right <= box(view.find(".empty")).right);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-not-repository-found-${mode}.png` });
    view.element.style.width = "16rem";
    await view.fixture.whenStable();
    const narrowInit: DOMRect = box(view.find(".init-here"));
    const narrowFound: DOMRect = box(view.find(".open-found"));

    expect([rem(init.left - text.left), rem(init.top - text.bottom) === rem(gap), rem(gap) > 0, fits, rem(narrowFound.left - box(view.find(".text")).left),
      rem(narrowFound.top - narrowInit.bottom) === rem(between), rem(between) > 0, narrowFound.right <= box(view.find(".empty")).right])
      .toEqual([0, true, true, true, 0, true, true, true]);
  });

  it.each(AppearanceFixture.modes)("draws the folder-failed state's icon, heading and text on one edge, in that order, with no action, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    onTestFinished(GitFolder.provide(context, computed((): string => {
      throw new Error("No chat is shown, so the app has no folder to give the Git view.");
    })));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "25rem";
    element.style.height = "40rem";
    await fixture.whenStable();

    const parts: readonly Element[] = [...element.querySelectorAll(".empty-icon, .heading, .text")];
    const boxes: readonly DOMRect[] = parts.map(t => box(t));
    expect(parts.map(t => (t.textContent ?? "").trim()))
      .toEqual(["error", "The app's folder couldn't be read", "No chat is shown, so the app has no folder to give the Git view."]);
    expect([rem(boxes[0]?.width ?? 0), new Set(boxes.map(t => rem(t.left))).size, element.querySelectorAll(".actions").length]).toEqual([1.25, 1, 0]);
    const empty: HTMLElement | null = element.querySelector<HTMLElement>(".empty");
    const emptyBox: DOMRect = box(empty);
    const emptyStyle: CSSStyleDeclaration = getComputedStyle(empty ?? element);
    expect(boxes.slice(1).map((t, i) => rem(t.top - (boxes[i]?.bottom ?? t.top)))).toEqual([0.5, 0.5]);
    expect([rem((boxes[0]?.left ?? 0) - emptyBox.left), rem((boxes[0]?.top ?? 0) - emptyBox.top)])
      .toEqual([rem(Number.parseFloat(emptyStyle.paddingLeft)), rem(Number.parseFloat(emptyStyle.paddingTop))]);
    expect(boxes.map(t => t.right <= emptyBox.right - Number.parseFloat(emptyStyle.paddingRight) + 1 / 32)).toEqual([true, true, true]);
    expect([getComputedStyle(parts[1] ?? element).fontSize, getComputedStyle(parts[2] ?? element).fontSize]).toEqual(["13px", "13px"]);

    await page.screenshot({ element, path: `${screenshots}/git-view-folder-failed-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("fits a dock's width in the app's narrowest window, 25rem by 27rem, with the inline diff open, and nothing clipped, outside it or overlapping, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.diff": diff.toJson() });
      view.state.fileLayout.set(GitFileLayout.List);
      await view.fixture.whenStable();
      view.element.style.width = "25rem";
      view.element.style.height = "27rem";
      const changes: HTMLElement = view.find("nol-git-file-group:nth-of-type(3)");
      changes.querySelector<HTMLElement>(".expand")?.click();
      await loadedAsync(view, changes);
      await view.fixture.whenStable();

      await page.screenshot({ element: view.element, path: `${screenshots}/git-view-narrow-${mode}.png` });
      expect(GitLayout.problemsOf(view.element).filter(t => !t.startsWith("scrolls sideways: div.diff "))).toEqual([]);
    });

  it.each(AppearanceFixture.modes)("closes the message heading up to its text, with nothing after it, while the app leaves AI features off, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.diff": diff.toJson() });
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.waitForAsync("nol-git-commit-card .heading");
    await view.fixture.whenStable();

    const heading: HTMLElement = view.find("nol-git-commit-card .heading");
    const text: DOMRect = box(heading.querySelector(".heading-text"));
    const field: DOMRect = box(view.find("nol-git-commit-card .field"));
    expect([view.all(".suggest").length, heading.children.length, rem(box(heading).right - text.right), rem(box(heading).height - text.height), rem(field.top - box(heading).bottom)])
      .toEqual([0, 1, 0, 0, rem(parseFloat(getComputedStyle(view.find("nol-git-commit-card")).rowGap))]);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-view-no-ai-${mode}.png` });
  });
});
