/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitBranchTrack, GitCommit, GitGraph, GitGraphCommit, GitRef, GitRemote, GitRepositoryItems, GitStash, GitTag, GitWorktrees, RefKind, RemoteTransport } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";

import { GitHistoryComponent } from "../../../../src/app/components/git-history/git-history.component.ts";
import { GitRepositoryComponent } from "../../../../src/app/components/git-repository/git-repository.component.ts";
import { GitAgentState } from "../../../../src/app/enums/git-agent-state.ts";
import { GitAgentRow } from "../../../../src/app/models/git-agent-row.ts";
import { GitPullRequestList } from "../../../../src/app/models/git-pull-request-list.ts";
import { GitPullRequestRow } from "../../../../src/app/models/git-pull-request-row.ts";
import { GitRepositoryLink } from "../../../../src/app/models/git-repository-link.ts";
import { GitAgents } from "../../../../src/app/services/git-agents.ts";
import { GitPullRequests } from "../../../../src/app/services/git-pull-requests.ts";
import { GitRepositoryLinks } from "../../../../src/app/services/git-repository-links.ts";
import { GitViewing } from "../../../../src/app/services/git-viewing.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

class RepositoryLook {
  private static readonly HEAD: string = "a".repeat(40);

  public static rem(pixels: number): number {
    return Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000 + 0;
  }

  public static box(element: Element | null): DOMRect {
    return element?.getBoundingClientRect() ?? new DOMRect();
  }

  public static untilAsync(done: () => boolean): Promise<void> {
    if (done())
      return Promise.resolve();
    return new Promise(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!done())
          return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
    });
  }

  public static readonly pullRequests: readonly GitPullRequestRow[] = [
    new GitPullRequestRow("214", "#214", "Draw lanes on a canvas", "https://github.com/example-owner/example-repository/pull/214", false, 2, 1, 0, 0, "feature"),
    new GitPullRequestRow("215", "#215", "Name each lane", "https://github.com/example-owner/example-repository/pull/215", false, 0, 1, 0, 0, "lanes")
  ];

  public static async renderAsync(extra: Readonly<Record<string, JsonValue>> = {},
    list: GitPullRequestList = GitPullRequestList.ready(RepositoryLook.pullRequests)): Promise<HTMLElement> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([], null, { head: RepositoryLook.HEAD, remote: new GitRemote("origin", "github.com", "example-owner/example-repository", RemoteTransport.Https) }).toJson(),
      "git.graph": new GitGraph([new GitGraphCommit(new GitCommit(RepositoryLook.HEAD, [], "Sample Author", "2026-11-06T17:30:00Z", "Start"), "author@example.com",
        [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")])], false).toJson(),
      "git.branches": GitFixtures.branches("main", ["feature", "main"]).toJson(),
      "git.worktrees": new GitWorktrees([]).toJson(),
      "git.repositoryItems": new GitRepositoryItems([], [], [], false).toJson(),
      "git.remoteTracks": { tracks: [] },
      ...extra
    };
    GitFixtures.answerWith(context, answers);
    context.allow("openDocument");
    onTestFinished(GitPullRequests.provide(context, {
      claims: t => t.host === "github.com", hostName: "GitHub", signInPage: "git-github.account",
      listFor: () => signal(list),
      refresh: () => undefined
    }));
    onTestFinished(GitRepositoryLinks.provide({ linksFor: () => [new GitRepositoryLink("sprint", "Sprint", "view_kanban", () => undefined)] }));
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitRepositoryComponent> = TestBed.createComponent(GitRepositoryComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "20rem";
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(".pull-request")) && !Object.isNull(element.querySelector("button[title=feature]")));
    return element;
  }
}

describe("GitRepositoryComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("puts the kit's spinner where the first branch's icon goes while the branches are read, centred in a branch row, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status().toJson(),
      "git.branches": GitFixtures.branches("main", ["feature", "main"]).toJson(),
      "git.worktrees": new GitWorktrees([]).toJson(),
      "git.repositoryItems": new GitRepositoryItems([], [], [], false).toJson(),
      "git.remoteTracks": { tracks: [] }
    };
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.branches"], answers);
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitRepositoryComponent> = TestBed.createComponent(GitRepositoryComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "20rem";
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(".row.reading nol-spinner:not(.nol-reveal-pending)")));
    await page.screenshot({ element, path: `${screenshots}/git-repository-reading-${mode}.png` });
    const header = (): DOMRect => RepositoryLook.box([...element.querySelectorAll("nol-section-header")].find(t => t.textContent?.includes("Branches") === true) ?? null);
    const reading: DOMRect = RepositoryLook.box(element.querySelector(".row.reading"));
    const spinner: DOMRect = RepositoryLook.box(element.querySelector(".row.reading nol-spinner"));
    const below: number = reading.top - header().bottom;

    await held.answerAsync("git.branches", answers["git.branches"] ?? null);
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("button[title=feature] .octicon")));
    const row: DOMRect = RepositoryLook.box(element.querySelector("button[title=feature]"));
    const icon: DOMRect = RepositoryLook.box(element.querySelector("button[title=feature] .octicon"));

    expect([RepositoryLook.rem(below - (row.top - header().bottom)), RepositoryLook.rem(reading.height - row.height), RepositoryLook.rem(spinner.left - icon.left), RepositoryLook.rem(spinner.width - icon.width),
      RepositoryLook.rem(spinner.top + spinner.height / 2 - reading.top - reading.height / 2)]).toEqual([0, 0, 0, 0, 0]);
    await KitIcon.expectNeutralAsync(element, ".row .octicon", ".row .ms:not(.current)");
  });

  it.each(AppearanceFixture.modes)("ends New branch's glyph where the Pull requests header's host label ends, and Fetch"
    + " all's at the same edge, the content padding inside the panel, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    const glyph = (selector: string): DOMRect => RepositoryLook.box(element.querySelector(`${selector} .nol-icon-button-glyph`));
    const host: DOMRect = RepositoryLook.box(element.querySelector("nol-git-pull-requests .host"));
    const probe: HTMLElement = document.body.appendChild(document.createElement("div"));
    probe.style.width = "var(--nol-icon)";
    const icon: number = RepositoryLook.rem(RepositoryLook.box(probe).width);
    probe.remove();

    expect([RepositoryLook.rem(glyph(".new-branch").width), RepositoryLook.rem(glyph(".fetch-all").width)]).toEqual([icon, icon]);
    expect([RepositoryLook.rem(glyph(".new-branch").right - host.right), RepositoryLook.rem(glyph(".fetch-all").right - host.right)]).toEqual([0, 0]);
    const edge: number = RightEdge.insideOf(element, RightEdge.contentInset());
    expect(RightEdge.missesOf(element, edge, [".new-branch", ".fetch-all", "nol-git-pull-requests .host"])).toEqual([]);
    expect(RowLook.underHeadersOf(element)).toEqual([0.125]);
  });

  it.each(AppearanceFixture.modes)("draws Fetch all and New branch as the kit's icon buttons, ending at one edge, New branch shown at rest, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const element: HTMLElement = await RepositoryLook.renderAsync();
      const fetchAll: HTMLElement | null = element.querySelector(".fetch-all");
      const newBranch: HTMLElement | null = element.querySelector(".new-branch");
      const probe: HTMLElement = document.body.appendChild(document.createElement("div"));
      probe.style.width = "var(--nol-icon-button-target)";
      const kit: number = RepositoryLook.rem(RepositoryLook.box(probe).width);
      probe.remove();

      expect([fetchAll?.hasAttribute("nol-icon-button"), newBranch?.hasAttribute("nol-icon-button")]).toEqual([true, true]);
      expect([RepositoryLook.rem(RepositoryLook.box(fetchAll).width), RepositoryLook.rem(RepositoryLook.box(fetchAll).height), RepositoryLook.rem(RepositoryLook.box(newBranch).width), RepositoryLook.rem(RepositoryLook.box(newBranch).height)]).toEqual([kit, kit, kit, kit]);
      expect(RepositoryLook.rem(RepositoryLook.box(newBranch).right - RepositoryLook.box(fetchAll).right)).toBe(0);
      expect(getComputedStyle(newBranch?.closest(".nol-section-header-actions") ?? element).opacity).toBe("1");
    });

  it("gives each half of the gap between two rows to the row beside it in every section, so no click between them is lost", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    const id: string = "0123456789abcdef0123456789abcdef01234567";
    const agents = signal(["Blame gutter", "Flaky watch test"].map(t => new GitAgentRow(t, t, GitAgentState.Working, "/work/site-agents")));
    onTestFinished(GitAgents.provide({ listFor: () => agents, open: () => undefined }));
    const element: HTMLElement = await RepositoryLook.renderAsync({
      "git.branches": GitFixtures.branches("main", ["feature", "main", "topic/lanes"], ["origin/feature", "origin/main", "origin/topic/lanes"]).toJson(),
      "git.repositoryItems": new GitRepositoryItems([new GitTag("v2", id), new GitTag("v1", id)], [new GitStash(0, "On main: tidy", id), new GitStash(1, "On main: try", id)], [], false).toJson()
    });
    for (const label of ["Remotes", "Tags", "Stashes"])
      [...element.querySelectorAll<HTMLElement>(".nol-section-header-toggle")].find(t => (t.textContent ?? "").includes(label))?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("[title='origin/']")));
    element.querySelector<HTMLElement>("[title='origin/']")?.click();
    await RepositoryLook.untilAsync(() => element.querySelectorAll(".remote").length === 2 && element.querySelectorAll("button.row.nested").length === 4);
    const runs: readonly (readonly Element[])[] = RowLook.runsOf(element.querySelectorAll("button.row"));

    expect(runs.map(t => [t[0]?.textContent?.includes("Changes") === true, t.length >= 2, RowLook.lostClicksOf(t)])).toEqual(Array.from({ length: 7 }, (_, i) => [i === 0, true, 0]));
  });

  it.each(AppearanceFixture.modes)("indents a pull request's dot and title as a branch row's icon and name, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    const branch: HTMLElement | null = element.querySelector("button[title=feature]");
    const pullRequest: HTMLElement | null = element.querySelector(".pull-request");

    expect(RepositoryLook.rem(RepositoryLook.box(pullRequest?.querySelector(".dot") ?? null).left - RepositoryLook.box(branch?.querySelector(".octicon") ?? null).left)).toBe(0);
    expect(RepositoryLook.rem(RepositoryLook.box(pullRequest?.querySelector(".title") ?? null).left - RepositoryLook.box(branch?.querySelector(".grow") ?? null).left)).toBe(0);
    expect(RepositoryLook.rem(RepositoryLook.box(pullRequest).left - RepositoryLook.box(branch).left)).toBe(0);
  });

  it.each(AppearanceFixture.modes)("draws why a read failed as a row above the pull requests it had, at their height and gap, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const until: Date = new Date();
    until.setDate(until.getDate() + 1);
    until.setHours(22, 42);
    const element: HTMLElement = await RepositoryLook.renderAsync({}, GitPullRequestList.failedBy(new RuntimeRequestException(FailureCode.Unavailable, "Used up.",
      { rateLimitedUntil: until.getTime() }), "No answer.", RepositoryLook.pullRequests));
    await page.screenshot({ element, path: `${screenshots}/git-repository-pull-requests-failed-${mode}.png` });
    const failure: DOMRect = RepositoryLook.box(element.querySelector("nol-git-pull-requests .failure"));
    const note: Element | null = element.querySelector("nol-git-pull-requests .failure .note");
    const [first, second] = [...element.querySelectorAll(".pull-request")].map(RepositoryLook.box);

    expect([note?.textContent?.trim(), (note?.scrollWidth ?? 0) <= (note?.clientWidth ?? 0), element.querySelector(".retry")]).toEqual(["Request limit used up until 10:42 PM", true, null]);
    expect([failure.height, failure.left].map(RepositoryLook.rem)).toEqual([first?.height ?? 0, first?.left ?? 0].map(RepositoryLook.rem));
    expect(RepositoryLook.rem((first?.top ?? 0) - failure.top)).toBe(RepositoryLook.rem((second?.top ?? 0) - (first?.top ?? 0)));
  });

  it.each(AppearanceFixture.modes)("draws every section as the kit's header: 1.5rem high, its caret where a top-level row's icon starts, its label where that row's name starts, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    const headers: HTMLElement[] = [...element.querySelectorAll<HTMLElement>("nol-section-header")];
    const icon: DOMRect = RepositoryLook.box(element.querySelector(".row.changes .ms"));
    const name: DOMRect = RepositoryLook.box(element.querySelector(".row.changes .grow"));
    const part = (header: HTMLElement, selector: string): DOMRect => RepositoryLook.box(header.querySelector(selector));

    expect(headers.map(t => t.querySelector(".nol-section-header-label")?.textContent?.trim())).toEqual(["Branches", "Pull requests", "Remotes", "Tags", "Stashes", "Worktrees", "Submodules"]);
    expect(headers.map(t => [RepositoryLook.rem(RepositoryLook.box(t).height), RepositoryLook.rem(part(t, ".nol-section-header-caret").left - icon.left),
      RepositoryLook.rem(part(t, ".nol-section-header-label").left - name.left)])).toEqual(headers.map(() => [1.5, 0, 0]));
  });

  it.each(AppearanceFixture.modes)("spaces Branches 0.625rem below the links and each section after it the panel's gap from the one before, its pull requests' last row included, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    const headers = (): HTMLElement[] => [...element.querySelectorAll<HTMLElement>("nol-section-header")];
    const headerOf = (name: string): HTMLElement | undefined => headers().find(t => t.querySelector(".nol-section-header-label")?.textContent?.trim() === name);
    const names = (): string[] => headers().map(t => t.querySelector(".nol-section-header-label")?.textContent?.trim() ?? "");
    headerOf("Branches")?.querySelector<HTMLElement>(".nol-section-header-toggle")?.click();
    headerOf("Pull requests")?.querySelector<HTMLElement>(".nol-section-header-toggle")?.click();
    await RepositoryLook.untilAsync(() => Object.isNull(element.querySelector("button[title=feature]")) && Object.isNull(element.querySelector(".pull-request")));
    const shown: HTMLElement[] = headers().slice(names().indexOf("Branches"));
    const collapsed: number[] = shown.slice(1).map((t, i) => RepositoryLook.rem(RepositoryLook.box(t).top - RepositoryLook.box(shown[i] ?? t).bottom));

    headerOf("Pull requests")?.querySelector<HTMLElement>(".nol-section-header-toggle")?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(".pull-request")));
    const rows: HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".pull-request")];
    const expanded: number = RepositoryLook.rem(RepositoryLook.box(headerOf("Remotes") ?? null).top - RepositoryLook.box(rows.at(-1) ?? null).bottom);
    const branches: HTMLElement | undefined = headerOf("Branches");
    const above: number = RepositoryLook.rem(RepositoryLook.box(branches ?? null).top - RepositoryLook.box(branches?.previousElementSibling ?? null).bottom);

    expect(shown.map(t => t.querySelector(".nol-section-header-label")?.textContent?.trim())).toEqual(["Branches", "Pull requests", "Remotes", "Tags", "Stashes", "Worktrees", "Submodules"]);
    expect([above, ...collapsed, expanded]).toEqual([0.625, ...Array.from({ length: 7 }, () => 0.125)]);
  });

  it.each(AppearanceFixture.modes)("lays a host's row out as History: the same height, icon and text edges, under it by the gap History keeps under Changes, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(".row.link")));
    const history: HTMLElement | null = element.querySelector(".row.history");
    const link: HTMLElement | null = element.querySelector(".row.link");
    const changes: HTMLElement | null = element.querySelector(".row.changes");

    expect([RepositoryLook.rem(RepositoryLook.box(link).height - RepositoryLook.box(history).height), RepositoryLook.rem(RepositoryLook.box(link).top - RepositoryLook.box(history).bottom) - RepositoryLook.rem(RepositoryLook.box(history).top - RepositoryLook.box(changes).bottom), RepositoryLook.rem(RepositoryLook.box(link).left - RepositoryLook.box(history).left),
      RepositoryLook.rem(RepositoryLook.box(link).right - RepositoryLook.box(history).right), RepositoryLook.rem(RepositoryLook.box(link?.querySelector(".ms") ?? null).left - RepositoryLook.box(history?.querySelector(".ms") ?? null).left),
      RepositoryLook.rem(RepositoryLook.box(link?.querySelector(".grow") ?? null).left - RepositoryLook.box(history?.querySelector(".grow") ?? null).left)]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it.each(AppearanceFixture.modes)("ends a remote branch's counts at a local branch's counts' end, at the same height in its row, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync({
      "git.branches": GitFixtures.branches("main", ["feature", "main"], ["origin/main"], [new GitBranchTrack("feature", 3, 0)]).toJson(),
      "git.remoteTracks": { tracks: [{ branch: "origin/main", ahead: 2, behind: 0 }] }
    });
    [...element.querySelectorAll<HTMLElement>("button.nol-section-header-toggle")].find(t => t.textContent?.includes("Remotes"))?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("[title='origin/']")));
    element.querySelector<HTMLElement>("[title='origin/']")?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("[title='origin/main'] .small")));
    const localRow: HTMLElement | null = element.querySelector("button[title=feature]");
    const remoteRow: HTMLElement | null = element.querySelector("[title='origin/main']");
    const local: Element | null = localRow?.querySelector(".small") ?? null;
    const remote: Element | null = remoteRow?.querySelector(".small") ?? null;

    expect([local?.textContent?.trim(), remote?.textContent?.trim()]).toEqual(["↑3", "↑2"]);
    expect(RepositoryLook.rem(RepositoryLook.box(remote).right - RepositoryLook.box(local).right)).toBe(0);
    expect(RepositoryLook.rem(RepositoryLook.box(remoteRow).right - RepositoryLook.box(localRow).right)).toBe(0);
    expect(RepositoryLook.rem((RepositoryLook.box(remote).top - RepositoryLook.box(remoteRow).top) - (RepositoryLook.box(local).top - RepositoryLook.box(localRow).top))).toBe(0);
  });

  it.each(AppearanceFixture.modes)("draws a remote branch's Switch to branch at its row's end on the row's fill in place of its "
    + "counts when it is hovered or focused, its glyph where the counts end and its name keeping its place, "
    + "and keeps the counts in its accessible name, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      const element: HTMLElement = await RepositoryLook.renderAsync({
        "git.branches": GitFixtures.branches("main", ["feature", "main"], ["origin/next"]).toJson(),
        "git.remoteTracks": { tracks: [{ branch: "origin/next", ahead: 2, behind: 1 }] }
      });
      [...element.querySelectorAll<HTMLElement>("button.nol-section-header-toggle")].find(t => t.textContent?.includes("Remotes"))?.click();
      await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("[title='origin/']")));
      element.querySelector<HTMLElement>("[title='origin/']")?.click();
      await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(".remote .count.behind")));
      const wrap: HTMLElement = element.querySelector<HTMLElement>(".remote") ?? element;
      const row: HTMLElement = wrap.querySelector<HTMLElement>(".row") ?? wrap;
      const actions: HTMLElement = wrap.querySelector<HTMLElement>(".actions") ?? wrap;
      const start = (): string => [...row.querySelectorAll(".grow, .count")].map(t => RepositoryLook.box(t)).map(t => `${t.left} ${t.right}`).join();
      const shown = (): readonly string[] => [getComputedStyle(actions).display, getComputedStyle(actions).backgroundColor, getComputedStyle(row).backgroundColor,
        getComputedStyle(row.querySelector(".count") ?? row).clipPath];
      const isNamed = (): boolean => page.getByRole("button", { name: /next.*2.*1/u }).elements().includes(row);
      const rest: string = start();
      const atRest: readonly string[] = [getComputedStyle(actions).display, getComputedStyle(row.querySelector(".count") ?? row).clipPath];
      const named: boolean[] = [isNamed()];
      const end: number = RightEdge.endOf(row.querySelector(".count.behind") ?? row);

      await userEvent.keyboard("{Shift}");
      row.focus();
      const focused: readonly unknown[] = [start(), ...shown()];
      named.push(isNamed());
      row.blur();
      await PointerFixture.hoverAsync(row);
      const hovered: readonly unknown[] = [start(), ...shown()];
      named.push(isNamed());
      const missed: readonly string[] = RightEdge.missesOf(wrap, end, [".switch"]);
      await page.screenshot({ element, path: `${screenshots}/git-repository-remote-switch-${mode}.png` });
      await userEvent.unhover(row);
      row.click();
      await RepositoryLook.untilAsync(() => row.classList.contains("sel"));
      const selected: readonly string[] = shown();

      expect(atRest).toEqual(["none", "none"]);
      expect(named).toEqual([true, true, true]);
      expect([focused[0], hovered[0], focused[1], hovered[1]]).toEqual([rest, rest, "flex", "flex"]);
      expect([focused[2], hovered[2]]).toEqual([focused[3], hovered[3]]);
      expect(focused[2]).not.toBe("rgba(0, 0, 0, 0)");
      expect([focused[4], hovered[4]]).toEqual(["inset(50%)", "inset(50%)"]);
      expect(selected[1]).toBe(selected[2]);
      expect(selected[1]).not.toBe(hovered[2]);
      expect(missed).toEqual([]);
    });

  it.each([[0, 0], [2, 0], [2, 1], [1284, 3671]])("keeps a nested remote's icon, name and counts in place and clear of its Switch at the narrowest dock, "
    + "%s ahead and %s behind", async (ahead, behind) => {
    AppearanceFixture.apply(DefaultTheme.theme);
    const name: string = "origin/a/b/c/topic";
    const element: HTMLElement = await RepositoryLook.renderAsync({
      "git.branches": GitFixtures.branches("main", ["feature", "main"], [name]).toJson(),
      "git.remoteTracks": { tracks: ahead + behind > 0 ? [{ branch: name, ahead, behind }] : [] }
    });
    element.style.width = "var(--nol-dock-min-size)";
    [...element.querySelectorAll<HTMLElement>("button.nol-section-header-toggle")].find(t => t.textContent?.includes("Remotes"))?.click();
    for (const folder of ["origin/", "origin/a/", "origin/a/b/", "origin/a/b/c/"]) {
      await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(`[title='${folder}']`)));
      element.querySelector<HTMLElement>(`[title='${folder}']`)?.click();
    }
    await RepositoryLook.untilAsync(() => element.querySelectorAll(`[title='${name}'] .count`).length === [ahead, behind].filter(t => t > 0).length
      && !Object.isNull(element.querySelector(`[title='${name}']`)));
    const row: HTMLElement = element.querySelector<HTMLElement>(`[title='${name}']`) ?? element;
    const wrap: HTMLElement = row.parentElement ?? element;
    const parts: readonly Element[] = [...row.querySelectorAll(".octicon, .grow, .count")];
    const places = (): readonly number[] => parts.map(t => t.getBoundingClientRect()).flatMap(t => [t.left, t.top, t.right, t.bottom]);
    const gap = (): number => RepositoryLook.box(wrap.querySelector(".switch")).left - RepositoryLook.box(row.querySelector(".grow")).right;
    (await AppearanceFixture.parkPointerAsync()).remove();
    row.scrollIntoView({ block: "center" });
    const resting: readonly number[] = places();

    await PointerFixture.hoverAsync(row);
    const hovered: readonly unknown[] = [places(), gap() >= 0];
    (await AppearanceFixture.parkPointerAsync()).remove();
    await userEvent.keyboard("{Shift}");
    row.focus({ preventScroll: true });

    expect(hovered).toEqual([resting, true]);
    expect([places(), gap() >= 0]).toEqual([resting, true]);
    expect(RepositoryLook.box(row.querySelector(".grow")).width).toBeGreaterThan(16);
    expect(Math.max(...parts.map(t => t.getBoundingClientRect().right))).toBeLessThanOrEqual(row.getBoundingClientRect().right - 7.5);
  });

  it.each(AppearanceFixture.modes.flatMap(t => [[t, "with"], [t, "without"]]))("fills only the remote row under the pointer, not a remote clicked before it "
    + "whose row or Switch still holds focus, so one row looks hovered at a time, and cuts a long name where a focused Switch begins, in %s mode, %s counts",
  async (mode, counted) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const long: string = "origin/a-remote-branch-whose-name-runs-on-past-where-switch-begins";
    const element: HTMLElement = await RepositoryLook.renderAsync({
      "git.branches": GitFixtures.branches("main", ["feature", "main"], ["origin/main", long]).toJson(),
      "git.remoteTracks": { tracks: counted === "with" ? [{ branch: long, ahead: 2, behind: 0 }] : [] }
    });
    element.style.width = "18rem";
    [...element.querySelectorAll<HTMLElement>("button.nol-section-header-toggle")].find(t => t.textContent?.includes("Remotes"))?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector("[title='origin/']")));
    element.querySelector<HTMLElement>("[title='origin/']")?.click();
    await RepositoryLook.untilAsync(() => !Object.isNull(element.querySelector(`[title='${long}']`)) && (counted === "without"
      || !Object.isNull(element.querySelector(`[title='${long}'] .count`))));
    const clicked: HTMLElement = element.querySelector<HTMLElement>(`[title='${long}']`) ?? element;
    const hovered: HTMLElement = element.querySelector<HTMLElement>("[title='origin/main']") ?? element;
    const local: HTMLElement = element.querySelector<HTMLElement>("button[title=feature]") ?? element;
    const actions: HTMLElement = clicked.parentElement?.querySelector<HTMLElement>(".actions") ?? element;
    const under: readonly HTMLElement[] = [...clicked.querySelectorAll<HTMLElement>(".grow, .count")];
    const name: HTMLElement = clicked.querySelector<HTMLElement>(".grow") ?? element;
    const places = (): readonly number[] => under.flatMap(t => [t.getBoundingClientRect().left, t.getBoundingClientRect().right]);
    const rest: string = getComputedStyle(clicked).backgroundColor;
    const resting: readonly number[] = places();
    await userEvent.click(clicked);
    local.click();
    await RepositoryLook.untilAsync(() => local.classList.contains("sel") && !clicked.classList.contains("sel"));
    await PointerFixture.hoverAsync(hovered);
    const looks = (): readonly unknown[] => [getComputedStyle(clicked).backgroundColor, getComputedStyle(actions).display,
      getComputedStyle(actions).backgroundColor, under.map(t => getComputedStyle(t).clipPath)];
    const rowFocused: readonly unknown[] = [document.activeElement === clicked, ...looks(), places()];
    const hoveredLook: readonly unknown[] = [getComputedStyle(hovered).backgroundColor === rest,
      getComputedStyle(hovered.parentElement?.querySelector(".actions") ?? hovered).display];
    await PointerFixture.hoverAsync(clicked);
    const pointed: readonly unknown[] = [places(), Math.abs(name.getBoundingClientRect().right - actions.getBoundingClientRect().left) < 1];
    actions.querySelector<HTMLElement>(".switch")?.focus();
    await PointerFixture.hoverAsync(hovered);
    const switchFocused: readonly unknown[] = [document.activeElement === actions.querySelector(".switch"), ...looks(), places()];
    const strip: DOMRect = actions.getBoundingClientRect();
    const cut: DOMRect = name.getBoundingClientRect();
    const clips = (counts: string): readonly string[] => counted === "with" ? ["none", counts] : ["none"];

    expect(rowFocused).toEqual([true, rest, "none", rest, clips("none"), resting]);
    expect(hoveredLook).toEqual([false, "flex"]);
    expect(pointed).toEqual([resting, true]);
    expect(switchFocused).toEqual([true, rest, "flex", rest, clips("inset(50%)"), resting]);
    expect(cut.left).toBe(resting[0]);
    expect(Math.abs(cut.right - strip.left)).toBeLessThan(1);
  });

  it.each(AppearanceFixture.modes)("marks History across the panel's row, in the kit's selected fill, once a click on it selects the newest commit, in %s mode", async mode => {
    onTestFinished(() => {
      GitViewing.branch.set(null);
      GitViewing.showChanges(GitFixtures.folder);
    });
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await RepositoryLook.renderAsync();
    const history: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    history.componentRef.setInput("instance", GitFixtures.folder);
    history.autoDetectChanges();
    const historyElement: HTMLElement = history.nativeElement;
    historyElement.style.display = "block";
    historyElement.style.height = "10rem";
    document.body.prepend(element);
    onTestFinished(() => element.remove());
    const row: HTMLElement | null = element.querySelector<HTMLElement>("button.row.history");
    const changes: HTMLElement | null = element.querySelector<HTMLElement>("button.row.changes");
    await Wait.until(() => Object.isNull(GitViewing.branch()) && !Object.isNull(historyElement.querySelector("[role=option]")));
    const probe: HTMLElement = document.createElement("div");
    probe.style.background = "var(--nol-selected)";
    element.append(probe);
    onTestFinished(() => probe.remove());

    row?.click();
    await Wait.until(() => row?.classList.contains("sel") === true);
    await page.screenshot({ element, path: `${screenshots}/git-repository-history-${mode}.png` });

    expect([getComputedStyle(row ?? element).backgroundColor, getComputedStyle(changes ?? element).backgroundColor === getComputedStyle(row ?? element).backgroundColor])
      .toEqual([getComputedStyle(probe).backgroundColor, false]);
    expect([RepositoryLook.rem(RepositoryLook.box(row).height), RepositoryLook.rem(RepositoryLook.box(row).left - RepositoryLook.box(changes).left), RepositoryLook.rem(RepositoryLook.box(row).width - RepositoryLook.box(changes).width)])
      .toEqual([1.5, 0, 0]);
    expect(RowLook.of(element.querySelectorAll("button.row:is(.changes, .history)"))).toEqual(RowLook.kit);
    expect(RepositoryLook.rem(RepositoryLook.box(row?.querySelector(".ms") ?? null).left - RepositoryLook.box(changes?.querySelector(".ms") ?? null).left)).toBe(0);
  });
});
