/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitHooks, GitRemote, GitSeenRepository, type GitStatus, RemoteTransport, StatusUpstream } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { cdp } from "vitest/browser";

import { GitPart } from "../../../../src/app/enums/git-part.ts";
import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { Resources } from "../../../../src/resources.ts";
import { BranchCardLayoutCase } from "../../../fixtures/branch-card-layout-case.fixture.ts";
import { GitBranchCardFixture } from "../../../fixtures/git-branch-card.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { NoPullCase } from "../../../fixtures/no-pull-case.fixture.ts";
import { PullReachCase } from "../../../fixtures/pull-reach-case.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";

describe("GitBranchCardComponent", () => {
  const branches = GitFixtures.branches("main", ["main", "sample-branch", "release"], ["origin/sample/4321-long-branch"]).toJson();

  it("names the branch, its upstream and how far apart they are, and pushes what is ahead", async () => {
    const status: GitStatus = GitFixtures.status([], new StatusUpstream("origin/main", 2, 1, false), { remote: new GitRemote("origin", "github.com", "example-owner/git", RemoteTransport.Https, undefined, "address") });
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.push": null, "git.status": status.toJson() });

    const shown: readonly string[] = [...view.texts(".branch"), ...GitBranchCardFixture.names(view, ".push"), ...view.texts(".upstream span")];
    await view.clickAsync(".push");

    expect(shown).toEqual(["main", "Push 2 commits to origin/main", "origin/main", "↑2 ahead · ↓1 behind"]);
    expect(view.requested("git.push")).toEqual([{ folder: GitFixtures.folder, basedOn: "f1", seen: GitSeenRepository.withRemoteOf(status).toJson() }]);
  });

  it("disables Push with nothing ahead, and says so when the upstream is gone", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/old", 0, 0, true)).toJson() });

    expect([...GitBranchCardFixture.names(view, ".push"), ...view.texts(".upstream span")]).toEqual(["Push", "origin/old is gone from its remote"]);
    expect(view.find<HTMLButtonElement>(".push").disabled).toBe(true);
  });

  it("offers to publish a branch with no upstream", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.push": null, "git.status": GitFixtures.status().toJson() });

    const shown: readonly string[] = [...GitBranchCardFixture.names(view, ".push"), ...view.texts(".upstream span")];
    await view.clickAsync(".push");

    expect(shown).toEqual(["Publish branch", "No upstream yet"]);
    expect(view.requested("git.push")).toEqual([{ folder: GitFixtures.folder, basedOn: "f1" }]);
  });

  it("names a detached HEAD by its short commit and offers no push", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { branch: null }).toJson() });

    expect(view.texts(".branch")).toEqual(["0123456"]);
    expect(view.all(".push")).toHaveLength(0);
  });

  it("names nothing for a detached HEAD with no commit yet", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { branch: null, head: null }).toJson() });

    expect(view.texts(".branch")).toEqual([""]);
  });

  it("pulls beside Push, naming what is behind, and sends the status it is based on", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.pull": null, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 0, 3, false)).toJson() });

    const shown: readonly string[] = GitBranchCardFixture.names(view, ".pull, .push");
    await view.clickAsync(".pull");

    expect(shown).toEqual(["Pull 3", "Push"]);
    expect(view.requested("git.pull")).toEqual([{ folder: GitFixtures.folder, basedOn: "f1" }]);
  });

  it("offers Pull with nothing behind, since a pull fetches first", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 0, 0, false)).toJson() });

    expect([GitBranchCardFixture.names(view, ".pull"), view.find<HTMLButtonElement>(".pull").disabled]).toEqual([["Pull"], false]);
  });

  it.each([
    new NoPullCase("without an upstream", GitFixtures.status()),
    new NoPullCase("on a detached HEAD", GitFixtures.status([], new StatusUpstream("origin/main", 0, 2, false), { branch: null }))
  ])("shows no Pull $name", async item => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": item.status.toJson() });

    expect(view.all(".pull")).toHaveLength(0);
  });

  it.each([new PullReachCase("the pointer"), new PullReachCase("focus")])("names the hooks a pull runs in Pull's tooltip, read once when $name reaches it", async item => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 0, 1, false)).toJson(),
      "git.pullHooks": new GitHooks(["post-merge", "reference-transaction"]).toJson()
    });
    const pull: HTMLButtonElement = view.find<HTMLButtonElement>(".pull");

    const before: string = GitBranchCardFixture.description(pull);
    item.reach(pull);
    await GitFixtures.untilAsync(() => !Object.isNull(view.state.pullHooks()));
    await view.fixture.whenStable();
    const loaded: string = GitBranchCardFixture.description(pull);
    pull.blur();
    item.reach(pull);
    await view.fixture.whenStable();

    expect([before, loaded]).toEqual([
      "Fetches and fast-forwards only", "Fetches and fast-forwards only. Hooks that may run: post-merge, reference-transaction"
    ]);
    expect(view.requested("git.pullHooks")).toEqual([{ folder: GitFixtures.folder }]);
  });

  it("disables Pull when the upstream is gone", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/old", 0, 0, true)).toJson() });

    expect(view.find<HTMLButtonElement>(".pull").disabled).toBe(true);
  });

  it("opens the branch menu from the name with its field focused, marks the current branch, lists local and remote branches, filters them, and switches", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.switchBranch": null, "git.status": GitFixtures.status().toJson(), "git.branches": branches });

    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    const opened: readonly unknown[] = [
      view.find(".name").getAttribute("aria-expanded"), document.activeElement === view.find(".filter"), view.texts(".menu .item .title"), view.texts(".menu .label"),
      view.all(".menu .separator").length, view.texts(".menu .item.current .title")
    ];
    const local: readonly Element[] = view.all(".menu .item").slice(1, 4);
    const look: readonly unknown[] = [RowLook.of(local), RowLook.lostClicksOf(local)];
    await GitBranchCardFixture.typeAsync(view, "LONG");
    const filtered: readonly string[] = view.texts(".menu .item .title");
    view.all(".menu .item")[1]?.click();
    await view.fixture.whenStable();

    expect(opened).toEqual([
      "true", true, ["Create branch from here…", "main", "sample-branch", "release", "origin/sample/4321-long-branch"], ["Local branches", "Remote branches"], 1, ["main"]
    ]);
    expect(look).toEqual([RowLook.kit, 0]);
    expect(filtered).toEqual(["Create branch LONG", "origin/sample/4321-long-branch"]);
    expect(view.requested("git.switchBranch")).toEqual([{ folder: GitFixtures.folder, name: "sample/4321-long-branch", basedOn: "f1", commit: GitFixtures.remoteIdOf(0), remoteBranch: "origin/sample/4321-long-branch" }]);
    expect(view.all(".menu")).toHaveLength(0);
  });

  it("starts on the current branch, moves through the menu with the arrow keys, wrapping at its ends, and chooses with Enter, giving focus back to the name", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.switchBranch": null, "git.status": GitFixtures.status().toJson(), "git.branches": branches });

    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    const first: readonly string[] = GitBranchCardFixture.activeTitles(view);
    await GitBranchCardFixture.pressAsync(view, "ArrowUp");
    const create: readonly string[] = GitBranchCardFixture.activeTitles(view);
    await GitBranchCardFixture.pressAsync(view, "ArrowUp");
    const wrapped: readonly string[] = GitBranchCardFixture.activeTitles(view);
    await GitBranchCardFixture.pressAsync(view, "ArrowDown");
    await GitBranchCardFixture.pressAsync(view, "ArrowDown");
    await GitBranchCardFixture.pressAsync(view, "ArrowDown");
    const third: readonly unknown[] = [GitBranchCardFixture.activeTitles(view), view.find(".filter").getAttribute("aria-activedescendant")];
    await GitBranchCardFixture.pressAsync(view, "a");
    await GitBranchCardFixture.pressAsync(view, "Enter");

    expect([first, create, wrapped, third]).toEqual([["main"], ["Create branch from here…"], ["origin/sample/4321-long-branch"], [["sample-branch"], "git-branch-option-2"]]);
    expect(view.requested("git.switchBranch")).toEqual([{ folder: GitFixtures.folder, name: "sample-branch", basedOn: "f1" }]);
    expect([view.all(".menu").length, document.activeElement === view.find(".name")]).toEqual([0, true]);
  });

  it("gives focus back to the name after a click chooses a branch, and marks the name aria-disabled while a write runs, saying for a click that the switch still runs", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.branches": branches });
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.switchBranch"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.branches": branches });
    const switched = vi.spyOn(view.state, "switchBranchAsync");
    const name: HTMLElement = view.find(".name");

    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    view.all(".menu .item")[2]?.click();
    await view.fixture.whenStable();
    const whileBusy: readonly unknown[] = [document.activeElement === name, name.getAttribute("aria-disabled"), name.hasAttribute("disabled")];
    await view.clickAsync(".name");
    const openedWhileBusy: number = view.all(".menu").length;
    await held.answerAsync("git.switchBranch", null);
    await switched.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect([whileBusy, openedWhileBusy, name.getAttribute("aria-disabled")]).toEqual([[true, "true", false], 0, "false"]);
    expect(view.context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.warnedNotice("Switch or create a branch", "Git is still running Switch branch. Try again once it ends.")]]);
  });

  it("closes the menu when focus leaves the card, keeps it open while focus stays in the card, and closes it on Escape from anywhere in the card", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)).toJson(), "git.branches": branches });
    const push: HTMLElement = view.find(".push");

    await view.clickAsync(".name");
    await view.waitForAsync(".filter");
    await GitBranchCardFixture.leaveAsync(view, view.find(".filter"), document.body);
    const afterLeaving: number = view.all(".menu").length;
    await GitBranchCardFixture.leaveAsync(view, push, document.body);
    await view.clickAsync(".name");
    await view.waitForAsync(".filter");
    await GitBranchCardFixture.leaveAsync(view, view.find(".filter"), push);
    const afterMovingInside: number = view.all(".menu").length;
    const handled: boolean = await GitBranchCardFixture.escapeAsync(view, push);
    const afterEscape: readonly unknown[] = [view.all(".menu").length, document.activeElement === view.find(".name")];
    push.focus();
    await GitBranchCardFixture.escapeAsync(view, view.find(".spacer"));

    expect([afterLeaving, afterMovingInside, handled, afterEscape]).toEqual([0, 1, true, [0, true]]);
    expect([view.all(".menu").length, document.activeElement === push]).toEqual([0, true]);
  });

  it("keeps the menu open on the empty create row, creates a branch from the typed name, and does nothing for the current branch", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.createBranch": null, "git.status": GitFixtures.status().toJson(), "git.branches": branches });

    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    view.all(".menu .item")[0]?.click();
    await view.fixture.whenStable();
    const stillOpen: number = view.all(".menu").length;
    view.all(".menu .item")[1]?.click();
    await view.fixture.whenStable();
    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    await GitBranchCardFixture.typeAsync(view, " feature/new ");
    view.all(".menu .item")[0]?.click();
    await view.fixture.whenStable();

    expect(stillOpen).toBe(1);
    expect(view.requested("git.switchBranch")).toEqual([]);
    expect(view.requested("git.createBranch")).toEqual([{ folder: GitFixtures.folder, name: "feature/new", basedOn: "f1" }]);
  });

  it("closes the menu on Escape, returning focus to the name, on a click outside, and from the name again", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.branches": branches });
    const name: HTMLElement = view.find(".name");

    await view.clickAsync(".name");
    await view.waitForAsync(".filter");
    view.find(".filter").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await view.fixture.whenStable();
    const afterEscape: readonly unknown[] = [view.all(".menu").length, document.activeElement === name];
    await view.clickAsync(".name");
    view.find(".menu").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await view.fixture.whenStable();
    const afterOutside: number = view.all(".menu").length;
    await view.clickAsync(".name");
    await view.clickAsync(".name");

    expect([afterEscape, afterOutside, view.all(".menu").length]).toEqual([[0, true], 0, 0]);
  });

  it("shows only the field until the branches load, and ignores the arrow keys and Enter meanwhile", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.branches"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });

    await view.clickAsync(".name");
    await view.waitForAsync(".filter");
    for (const key of ["ArrowDown", "Enter"])
      view.find(".filter").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await view.fixture.whenStable();
    const before: readonly unknown[] = [view.all(".menu [role=option]").length, view.all(".menu").length, view.find(".filter").getAttribute("aria-activedescendant")];
    await held.answerAsync("git.branches", branches);
    await GitFixtures.untilAsync(() => !Object.isNull(view.state.branches()));
    await view.fixture.whenStable();

    expect(before).toEqual([0, 1, null]);
    expect(view.all(".menu [role=option]")).toHaveLength(5);
  });

  it("cuts a long branch name, and a long branch in the menu, with an ellipsis, showing the card's whole in a tooltip and none on the menu's row", async () => {
    const long: string = "sample/1234-a-branch-whose-name-is-far-too-long-for-the-card-to-show-whole";
    const remote: string = `origin/${long}-on-the-remote`;
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([], null, { branch: long }).toJson(), "git.branches": GitFixtures.branches(long, [long, "main"], [remote]).toJson()
    }, ".body", [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    view.element.style.width = "25rem";
    view.element.style.height = "40rem";
    await view.fixture.whenStable();

    const branch: HTMLElement = view.find(".branch");
    AppearanceFixture.expectTruncates(branch);
    const shownName: string = await GitBranchCardFixture.tooltipAsync(view, branch, long);
    await view.clickAsync(".name");
    await view.waitForAsync(".menu [role=option]");
    await view.fixture.whenStable();
    const title: HTMLElement = view.all(".menu .item .title").find(t => t.textContent === remote) ?? view.find(".menu");
    AppearanceFixture.expectTruncates(title);
    const shownTitle: readonly string[] = await view.tooltipsWhileHoveringAsync([title, view.find(".history")], Resources.openHistoryTitle);

    expect([shownName, shownTitle, view.find(".name").getAttribute("aria-label")?.includes(long)])
      .toEqual([long, [Resources.openHistoryTitle], true]);
  });

  it.each([
    new BranchCardLayoutCase("long", ThemeMode.Light, "none", "25rem"), new BranchCardLayoutCase("long", ThemeMode.Dark, "none", "25rem"),
    new BranchCardLayoutCase("long", ThemeMode.Light, "active", "25rem"), new BranchCardLayoutCase("long", ThemeMode.Dark, "active", "25rem"),
    new BranchCardLayoutCase("long", ThemeMode.Light, "none", "60rem"), new BranchCardLayoutCase("short", ThemeMode.Light, "none", "25rem"),
    new BranchCardLayoutCase("short", ThemeMode.Dark, "none", "25rem"), new BranchCardLayoutCase("short", ThemeMode.Light, "active", "25rem"),
    new BranchCardLayoutCase("short", ThemeMode.Light, "none", "60rem")
  ])("lays out the chevron and icon buttons with a $kind name, $mode, forced colours $forcedColors, $width wide", async item => {
    const branch: string = item.branch;
    AppearanceFixture.apply(DefaultTheme.theme, item.mode);
    onTestFinished(() => AppearanceFixture.reset());
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: item.forcedColors }] });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
    });
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream(`origin/${branch}`, 2, 1, false), { branch }).toJson()
    });
    view.element.style.width = item.width;
    await view.fixture.whenStable();

    const name: DOMRect = view.find(".name").getBoundingClientRect();
    const text: DOMRect = view.find(".branch").getBoundingClientRect();
    const chevron: DOMRect = view.find(".chevron").getBoundingClientRect();

    AppearanceFixture.expectPixels(chevron.width, AppearanceFixture.toPixels(1));
    AppearanceFixture.expectPixels(chevron.height, AppearanceFixture.toPixels(1));
    AppearanceFixture.expectPixels(chevron.left - text.right, AppearanceFixture.toPixels(0.25));
    AppearanceFixture.expectPixels((chevron.top + chevron.bottom) / 2, (text.top + text.bottom) / 2);
    AppearanceFixture.expectPixels(name.right - chevron.right, AppearanceFixture.toPixels(0.25));
    expect(name.height).toBeGreaterThanOrEqual(24);
    if (item.truncates)
      AppearanceFixture.expectTruncates(view.find(".branch"));

    const card: HTMLElement = view.find("nol-git-branch-card");
    const recent: DOMRect = view.find(".recent-actions .recent").getBoundingClientRect();
    const history: DOMRect = view.find(".history").getBoundingClientRect();
    const pull: DOMRect = view.find(".pull").getBoundingClientRect();
    const push: DOMRect = view.find(".push").getBoundingClientRect();
    for (const button of [recent, history, pull, push]) {
      AppearanceFixture.expectPixels(button.width, recent.width);
      AppearanceFixture.expectPixels(button.height, recent.height);
      AppearanceFixture.expectPixels((button.top + button.bottom) / 2, (name.top + name.bottom) / 2);
    }
    AppearanceFixture.expectPixels(recent.left - name.right, AppearanceFixture.toPixels(0.5));
    AppearanceFixture.expectPixels(pull.left - history.right, AppearanceFixture.toPixels(0.5));
    AppearanceFixture.expectPixels(push.left - pull.right, AppearanceFixture.toPixels(0.5));
    const right: number = card.getBoundingClientRect().right - card.clientLeft - Number.parseFloat(getComputedStyle(card).paddingRight);
    AppearanceFixture.expectPixels(right - push.right, 0);
    expect(history.left - recent.right).toBeGreaterThanOrEqual(AppearanceFixture.toPixels(0.5) - 0.5);
  });

  it("opens History for the folder the view shows from the card's Open history button, named in its tooltip and for screen readers, and logs a refusal", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() }, ".body", [TooltipFixture.atOnce]);
    let refused: boolean = false;
    view.context.answer("runCommandAsync", () => refused ? Promise.reject(new Error("No history.")) : Promise.resolve(null));
    const history: HTMLElement = view.find(".history");

    await view.clickAsync(".history");
    refused = true;
    const logged: Promise<void> = GitFixtures.loggedAsync(view.context, 1);
    await view.clickAsync(".history");
    await logged;
    await PointerFixture.hoverAsync(history);
    await view.untilAsync(() => document.querySelector("nol-tooltip")?.textContent?.trim() === "Open history");

    expect([history.getAttribute("aria-label"), view.context.callsOf("runCommandAsync"), view.context.callsOf("log")]).toEqual([
      "Open history", [["git.openHistory", { folder: GitFixtures.folder }], ["git.openHistory", { folder: GitFixtures.folder }]],
      [[`The Git view couldn't open the history of ${GitFixtures.folder}: No history.`]]
    ]);
  });

  it("shows no Open history button in a window that takes no History", async () => {
    GitViewOptions.parts.set([GitPart.View]);
    onTestFinished(() => GitViewOptions.parts.set(null));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });

    expect([view.all(".history").length, view.all(".recent-actions .recent").length]).toEqual([0, 1]);
  });
});
