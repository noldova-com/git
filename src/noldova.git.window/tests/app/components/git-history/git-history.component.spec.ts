/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ApplicationRef, ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import {
  FailureCode, FileState, GitChanged, GitCommit, GitGraph, GitGraphCommit, GitNames, GitRef, GitRemote, GitRepositoryScan, GitSeenRepository, type GitStatus, type JsonValue, RefKind,
  RemoteTransport, ScanEnd, StatusUpstream
} from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitHistoryComponent } from "../../../../src/app/components/git-history/git-history.component.ts";
import { GitPart } from "../../../../src/app/enums/git-part.ts";
import { GitBranchView } from "../../../../src/app/models/git-branch-view.ts";
import type { GitCommitView } from "../../../../src/app/models/git-commit-view.ts";
import { GitAvatars } from "../../../../src/app/services/git-avatars.ts";
import { GitCommitDetails } from "../../../../src/app/services/git-commit-details.ts";
import type { GitDetailView } from "../../../../src/app/services/git-detail-view.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitPendingSwitch } from "../../../../src/app/services/git-pending-switch.ts";
import { GitRecentRepositories } from "../../../../src/app/services/git-recent-repositories.ts";
import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { GitViewing } from "../../../../src/app/services/git-viewing.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

class RenderedHistory {
  public readonly element: HTMLElement;
  public readonly context: FakeWindowPartContext;

  public constructor(element: HTMLElement, context: FakeWindowPartContext) {
    this.element = element;
    this.context = context;
  }
}

class Gate {
  public readonly promise: Promise<void>;
  public readonly open: () => void;

  public constructor(promise: Promise<void>, open: () => void) {
    this.promise = promise;
    this.open = open;
  }
}

describe("GitHistoryComponent", () => {
  const graph: GitGraph = new GitGraph([
    new GitGraphCommit(new GitCommit("a".repeat(40), ["b".repeat(40)], "Sample Author", "2026-11-06T17:30:00Z", "Second"), "author@example.com",
      [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")]),
    new GitGraphCommit(new GitCommit("b".repeat(40), [], "Sample Author", "2026-11-05T17:30:00Z", "First"), "author@example.com", [])
  ], false);

  it("watches its folder and reads it once when it opens, not again on what it read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;

    await new Promise<void>(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (element.querySelectorAll("[role=option]").length === 2) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(element, { childList: true, subtree: true });
    });
    await fixture.whenStable();
    const calls: readonly string[] = context.callsOf("requestAsync").map(t => String(t[0]));

    expect(["git.watch", "git.unwatch", "git.graph", "git.status"].map(t => calls.filter(u => u === t).length)).toEqual([1, 0, 1, 1]);
  });

  const graphWithHeadOn = (branch: string, tags: readonly string[] = []): GitGraph => new GitGraph([
    new GitGraphCommit(new GitCommit("a".repeat(40), ["b".repeat(40)], "Sample Author", "2026-11-06T17:30:00Z", "Second"), "author@example.com",
      [...branch === "main" ? [new GitRef(RefKind.Head, "main")] : [], new GitRef(RefKind.Branch, "main")]),
    new GitGraphCommit(new GitCommit("b".repeat(40), [], "Sample Author", "2026-11-05T17:30:00Z", "First"), "author@example.com",
      [...branch === "feature" ? [new GitRef(RefKind.Head, "feature")] : [], new GitRef(RefKind.Branch, "feature"), ...tags.map(t => new GitRef(RefKind.Tag, t))])
  ], false);

  const untilAsync = (element: HTMLElement, done: () => boolean): Promise<void> => {
    if (done())
      return Promise.resolve();
    return new Promise<void>(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!done())
          return;
        observer.disconnect();
        resolve();
      });
      observer.observe(element, { attributes: true, childList: true, subtree: true });
    });
  };

  const ringOf = (element: HTMLElement): number => [...element.querySelectorAll("[role=option]")].findIndex(t => !Object.isNull(t.querySelector("circle.ring")));

  const renderAsync = async (shown: () => GitGraph): Promise<RenderedHistory> => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new GitHeldRequests(context, ["git.status"], { ...GitFixtures.watching, "git.graph": () => shown().toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await untilAsync(element, () => ringOf(element) === 0);
    return new RenderedHistory(element, context);
  };

  const gate = (): Gate => {
    let open: () => void = () => undefined;
    const promise: Promise<void> = new Promise<void>(resolve => {
      open = resolve;
    });
    return new Gate(promise, open);
  };

  it("shows each author's picture in place of their initials once a host has it, as a circle of the same size in the same place, asking by the row's commit", async () => {
    const image = signal<string | null>(null);
    const asked: string[] = [];
    onTestFinished(GitAvatars.provide({
      avatarOf: (folder, email, commitId) => {
        asked.push(`${folder} ${email} ${commitId}`);
        return commitId === "a".repeat(40) ? image() : null;
      }
    }));
    const { element } = await renderAsync(() => graph);
    await untilAsync(element, () => element.querySelectorAll("span.av").length === 2);
    const rem = (pixels: number): number => pixels / parseFloat(getComputedStyle(document.documentElement).fontSize);
    const boxOf = (): readonly number[] => {
      const avatar = element.querySelector(".av")?.getBoundingClientRect();
      const cell = element.querySelector(".av")?.parentElement?.getBoundingClientRect();
      return [rem((avatar?.left ?? 0) - (cell?.left ?? 0)), rem((avatar?.top ?? 0) - (cell?.top ?? 0)), rem(avatar?.width ?? 0), rem(avatar?.height ?? 0)];
    };
    const initials = boxOf();

    image.set("data:image/png;base64,iVBORw0KGgo=");
    await untilAsync(element, () => element.querySelectorAll("img.av").length === 1);

    const picture = element.querySelector("img.av");
    expect([boxOf(), element.querySelectorAll("span.av").length, picture?.getAttribute("src"), getComputedStyle(picture ?? element).borderRadius])
      .toEqual([initials, 1, "data:image/png;base64,iVBORw0KGgo=", "50%"]);
    expect(initials.slice(2)).toEqual([1.125, 1.125]);
    expect([...new Set(asked)].sort()).toEqual([`${GitFixtures.folder} author@example.com ${"a".repeat(40)}`, `${GitFixtures.folder} author@example.com ${"b".repeat(40)}`]);
  });

  it("draws the graph before the status answers, moves the current branch's ring at the click, and keeps it once a read after the switch agrees", async () => {
    let shown: GitGraph = graphWithHeadOn("main");
    const { element, context } = await renderAsync(() => shown);
    const switching = gate();

    const done: Promise<void> = GitPendingSwitch.runAsync(GitFixtures.folder, "feature", () => switching.promise);
    await untilAsync(element, () => ringOf(element) === 1);
    shown = graphWithHeadOn("feature", ["v1"]);
    switching.open();
    await done;
    await untilAsync(element, () => !Object.isNull(element.querySelector(".chip.ltag")));

    expect([ringOf(element), context.callsOf("requestAsync").filter(t => t[0] === "git.graph").length]).toEqual([1, 2]);
  });

  it("puts the ring back on the old branch once a read after a refused switch shows it there", async () => {
    const { element } = await renderAsync(() => graphWithHeadOn("main"));
    const switching = gate();

    const done: Promise<void> = GitPendingSwitch.runAsync(GitFixtures.folder, "feature", () => switching.promise);
    await untilAsync(element, () => ringOf(element) === 1);
    switching.open();
    await done;
    await untilAsync(element, () => ringOf(element) === 0);

    expect(ringOf(element)).toBe(0);
  });

  it("reads further pages until a viewed branch's commit shows, then selects it and shows it in the Commit view; a click on the changes row shows the changes again", async () => {
    onTestFinished(() => {
      GitViewing.branch.set(null);
      GitViewing.showChanges(GitFixtures.folder);
    });
    const commitAt = (index: number, refs: readonly GitRef[]): GitGraphCommit => new GitGraphCommit(
      new GitCommit(index.toString(16).padStart(40, "0"), [(index + 1).toString(16).padStart(40, "0")], "Sample Author", "2026-11-06T17:30:00Z", `Commit ${index}`),
      "author@example.com", refs);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("requestAsync", async (method: string, params: unknown) => {
      if (method === "git.graph")
        return Object.isObject(params) && "skip" in params && params.skip === 0
          ? new GitGraph([commitAt(1, [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")]), commitAt(2, [])], true).toJson()
          : new GitGraph([commitAt(3, []), commitAt(4, [new GitRef(RefKind.Branch, "old")])], false).toJson();
      return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() }, method);
    });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const selected = (): string => (element.querySelector("[aria-selected=true]")?.textContent ?? "").replace(/\s+/gu, " ").trim();
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length > 0);

    GitViewing.branch.set(new GitBranchView(GitFixtures.folder, "old", false));
    await untilAsync(element, () => selected().includes("Commit 4"));
    const shown: string | undefined = GitViewing.commitOf(GitFixtures.folder)?.commit.commit.subject;
    element.querySelector<HTMLElement>("[role=option]")?.click();
    await untilAsync(element, () => Object.isNull(GitViewing.commitOf(GitFixtures.folder)));
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    options()[2]?.click();
    await untilAsync(element, () => selected().includes("Commit 2"));
    GitViewing.showChanges(GitFixtures.folder);
    await untilAsync(element, () => options()[0]?.getAttribute("aria-selected") === "true");

    expect([shown, context.callsOf("requestAsync").filter(t => t[0] === "git.graph").length, GitViewing.branch()]).toEqual(["Commit 4", 2, null]);
  });

  it("brings the Commit view to the front, through showView only, once for each commit the person clicks, and shows its choice there until it closes",
    async () => {
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const details: GitDetailView<GitCommitView> = GitCommitDetails.of(context);
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    await untilAsync(element, () => options().length === 2);
    const opened: number = context.callsOf("openView").length;

    options()[1]?.click();
    await fixture.whenStable();
    const first: string | undefined = details.shown()?.commit.commit.subject;
    options()[0]?.click();
    await fixture.whenStable();
    const second: string | undefined = details.shown()?.commit.commit.subject;
    fixture.destroy();

    expect([opened, context.callsOf("openView"), context.callsOf("showView"), first, second, details.shown()])
      .toEqual([0, [], [["git.repository"], ["git.commitView"], ["git.commitView"]],
        "First", "Second", null]);
  });

  it("brings the Git view forward when the person clicks the changes row, and not when the arrow keys reach it", async () => {
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": graph.toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    await untilAsync(element, () => options().length === 3);
    options()[1]?.click();
    await untilAsync(element, () => !Object.isNull(GitViewing.commitOf(GitFixtures.folder)));
    const keyed: number = context.callsOf("showView").length;
    options()[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    await untilAsync(element, () => Object.isNull(GitViewing.commitOf(GitFixtures.folder)));
    const afterKey: number = context.callsOf("showView").length;

    options()[0]?.click();
    await fixture.whenStable();

    expect([afterKey - keyed, context.callsOf("showView").slice(afterKey)]).toEqual([0, [["git.view"]]]);
  });

  it("keeps the focus in History as Down moves from the changes row through the commits, never showing the Commit view, which shows each one",
    async () => {
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": graph.toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const details: GitDetailView<GitCommitView> = GitCommitDetails.of(context);
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    const down = (): void => {
      element.querySelector<HTMLElement>("[aria-selected=true]")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    };
    await untilAsync(element, () => options().length === 3);
    options()[0]?.click();
    await fixture.whenStable();
    const before: number = context.callsOf("showView").length;

    down();
    await untilAsync(element, () => options()[1]?.getAttribute("aria-selected") === "true");
    const first: string | undefined = details.shown()?.commit.commit.subject;
    down();
    await untilAsync(element, () => options()[2]?.getAttribute("aria-selected") === "true");
    const second: string | undefined = details.shown()?.commit.commit.subject;

    expect([first, second, context.callsOf("showView").slice(before).filter(t => t[0] === "git.commitView"), context.callsOf("openView")])
      .toEqual(["Second", "First", [], []]);
  });

  const downWithoutCommitViewAsync = async (context: FakeWindowPartContext, element: HTMLElement): Promise<readonly unknown[]> => {
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    const selectedAt = (): number => options().findIndex(t => t.getAttribute("aria-selected") === "true");
    await untilAsync(element, () => options().length === 3 && selectedAt() >= 0 && selectedAt() < 2);
    const before: number = selectedAt();
    element.querySelector<HTMLElement>("[aria-selected=true]")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await untilAsync(element, () => selectedAt() === before + 1);
    return [Object.isNull(GitCommitDetails.of(context).shown()), context.callsOf("showView").filter(t => t[0] === "git.commitView")];
  };

  it("ends a click's wait for a commit once a tag's commit is never found, so keyboard Down then keeps the focus in the history", async () => {
    onTestFinished(() => {
      GitViewing.branch.set(null);
      GitViewing.showChanges(GitFixtures.folder);
    });
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": graph.toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    GitViewing.branch.set(new GitBranchView(GitFixtures.folder, "", false, "f".repeat(40)));
    GitCommitDetails.of(context).bringForward();
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();

    expect(await downWithoutCommitViewAsync(context, fixture.nativeElement)).toEqual([false, []]);
  });

  it("ends a click's wait for a commit once the page read looking for a tag's commit fails, so keyboard Down then keeps the focus in the history", async () => {
    onTestFinished(() => {
      GitViewing.branch.set(null);
      GitViewing.showChanges(GitFixtures.folder);
    });
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("requestAsync", async (method: string, params: unknown) => {
      if (method === "git.graph" && Object.isObject(params) && "skip" in params && params.skip !== 0)
        throw new Error("page broke");
      if (method === "git.graph")
        return new GitGraph(graph.commits, true).toJson();
      return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() }, method);
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    const handled: WritableSignal<readonly string[]> = signal([]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.update(t => [...t, String(error)]));
    GitViewing.branch.set(new GitBranchView(GitFixtures.folder, "", false, "f".repeat(40)));
    GitCommitDetails.of(context).bringForward();
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    await untilAsync(fixture.nativeElement, () => context.callsOf("requestAsync").some(t => t[0] === "git.graph" && Object.isObject(t[1]) && "skip" in t[1] && t[1].skip !== 0));
    await fixture.whenStable();

    expect([...await downWithoutCommitViewAsync(context, fixture.nativeElement), [...new Set(handled())]]).toEqual([false, [], ["Error: page broke"]]);
  });

  it("keeps each folder's chosen commit, so a commit chosen in one History leaves another folder's History on its own", async () => {
    const other: string = "/work/other";
    onTestFinished(() => [GitFixtures.folder, other].forEach(t => GitViewing.showChanges(t)));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    const historyOf = (folder: string): HTMLElement => {
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", folder);
      fixture.autoDetectChanges();
      return fixture.nativeElement;
    };
    const first: HTMLElement = historyOf(GitFixtures.folder);
    const second: HTMLElement = historyOf(other);
    const options = (element: HTMLElement): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    const selected = (element: HTMLElement): string => (element.querySelector("[aria-selected=true]")?.textContent ?? "").replace(/\s+/gu, " ").trim();
    await untilAsync(first, () => options(first).length === 2);
    await untilAsync(second, () => options(second).length === 2);

    options(first)[1]?.click();
    await untilAsync(first, () => selected(first).includes("First"));
    options(second)[0]?.click();
    await untilAsync(second, () => selected(second).includes("Second"));

    expect([GitViewing.commitOf(GitFixtures.folder)?.commit.commit.subject, GitViewing.commitOf(other)?.commit.commit.subject, selected(first).includes("First")])
      .toEqual(["First", "Second", true]);
  });

  it("points the panels at its repository only once its tab is the window's active document, whatever tab is drawn in front of it", async () => {
    const active: WritableSignal<boolean> = signal(false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }]);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", "/work/other");
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const before: string | null = GitFolder.folder();

    active.set(true);
    await fixture.whenStable();

    expect([before, GitFolder.folder()]).toEqual([GitFixtures.folder, "/work/other"]);
  });

  it("brings the Repository view forward, wherever the person put it, each time its tab becomes the window's active document", async () => {
    const active: WritableSignal<boolean> = signal(false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }]);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const behind: number = context.callsOf("showView").length;

    active.set(true);
    await fixture.whenStable();
    active.set(false);
    await fixture.whenStable();
    active.set(true);
    await fixture.whenStable();

    expect([behind, context.callsOf("showView")]).toEqual([0, [["git.repository"], ["git.repository"]]]);
  });

  it("brings no Repository view forward as its tab becomes the window's active document while the app takes the Git view and History only", async () => {
    GitViewOptions.parts.set([GitPart.View, GitPart.History]);
    onTestFinished(() => GitViewOptions.parts.set(null));
    const active: WritableSignal<boolean> = signal(false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }]);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    await fixture.whenStable();

    active.set(true);
    await fixture.whenStable();

    expect([active(), context.callsOf("showView")]).toEqual([true, []]);
  });

  it("opens the Commit document of its repository, titled by the commit, for each commit the person clicks while the app takes History without the Commit view, and never the Commit view", async () => {
    GitViewOptions.parts.set([GitPart.View, GitPart.History]);
    onTestFinished(() => GitViewOptions.parts.set(null));
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": graph.toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    await untilAsync(element, () => options().length === 3);

    options()[1]?.click();
    await untilAsync(element, () => GitViewing.commitOf(GitFixtures.folder)?.commit.commit.id === "a".repeat(40));
    options()[2]?.click();
    await untilAsync(element, () => GitViewing.commitOf(GitFixtures.folder)?.commit.commit.id === "b".repeat(40));

    expect([context.callsOf("openDocument"), context.callsOf("showView").filter(t => t[0] === Resources.commitDetailViewName),
      GitCommitDetails.of(context).shown()]).toEqual([[
      [Resources.commitDocumentName, GitFixtures.folder, Resources.formatCommitDocumentTitle(GitFixtures.folder, "a".repeat(40))],
      [Resources.commitDocumentName, GitFixtures.folder, Resources.formatCommitDocumentTitle(GitFixtures.folder, "b".repeat(40))]
    ], [], null]);
  });

  it("brings no Git view forward when the person clicks the changes row while the app takes History without the Git view", async () => {
    GitViewOptions.parts.set([GitPart.History]);
    onTestFinished(() => GitViewOptions.parts.set(null));
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": graph.toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const options = (): readonly HTMLElement[] => [...element.querySelectorAll<HTMLElement>("[role=option]")];
    await untilAsync(element, () => options().length === 3);
    options()[1]?.click();
    await untilAsync(element, () => !Object.isNull(GitViewing.commitOf(GitFixtures.folder)));
    const before: number = context.callsOf("showView").length;

    options()[0]?.click();
    await untilAsync(element, () => Object.isNull(GitViewing.commitOf(GitFixtures.folder)));

    expect(context.callsOf("showView").slice(before)).toEqual([]);
  });

  it("puts its repository first among the repositories opened lately once its first read finds it, as a tab restored with the window or opened from the panel does", async () => {
    onTestFinished(() => GitRecentRepositories.forget(new Set(["/work/restored", "/work/earlier"])));
    GitRecentRepositories.remember("/work/restored");
    GitRecentRepositories.remember("/work/earlier");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", "/work/restored");
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length === 2);

    expect(GitRecentRepositories.recent().slice(0, 2)).toEqual(["/work/restored", "/work/earlier"]);
  });

  it.each(AppearanceFixture.modes)("sets its columns edge to edge at any width, giving up columns as it narrows, ending the date"
    + " the content padding inside the panel, with a line under the toolbar, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.height = "20rem";
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length === 2);
    const abut = (selector: string): boolean => {
      const boxes: DOMRect[] = [...element.querySelectorAll(selector)].map(t => t.getBoundingClientRect()).filter(t => t.width > 0);
      return boxes.every((box, index) => index === 0 || Math.abs(box.left - (boxes[index - 1]?.right ?? 0)) < 0.5);
    };
    const measure = (width: string): readonly unknown[] => {
      element.style.width = width;
      return [[...element.querySelectorAll(".header > .cell")].filter(t => t.getBoundingClientRect().width > 0).length, abut(".header > .cell")];
    };
    const misses = (width: string): readonly string[] => {
      element.style.width = width;
      return RightEdge.missesOf(element, RightEdge.insideOf(element, RightEdge.contentInset()), [".toolbar .field", ".header > .cell:last-child", "[role=option] > .cell:last-child"]);
    };

    expect([measure("80rem"), measure("50rem"), measure("30rem")]).toEqual([[5, true], [5, true], [3, true]]);
    expect([misses("80rem"), misses("50rem")]).toEqual([[], []]);
    const toolbar: HTMLElement = element.querySelector<HTMLElement>(".toolbar") ?? element;
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = "var(--nol-border)";
    toolbar.append(probe);
    expect([getComputedStyle(toolbar).borderBottomWidth, getComputedStyle(toolbar).borderBottomColor, toolbar.getBoundingClientRect().height
      / parseFloat(getComputedStyle(document.documentElement).fontSize)]).toEqual(["1px", getComputedStyle(probe).color, 2]);
    probe.remove();
  });

  it.each(AppearanceFixture.modes)("ends the toolbar field, the header's date and every row's on one edge the content padding inside the panel while the list"
    + " scrolls, with and without a 0.375rem edge standing in for the scrollbar headless Chromium hides, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const idOf = (index: number): string => index.toString(16).padStart(40, "0");
    const long: GitGraph = new GitGraph(Array.from({ length: 60 }, (_, index) => new GitGraphCommit(
      new GitCommit(idOf(index), index < 59 ? [idOf(index + 1)] : [], "Sample Author", "2026-11-06T17:30:00Z", `Change ${String(index)}`), "author@example.com", [])), false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": long.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "60rem";
    element.style.height = "15rem";
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length > 4);
    const list: HTMLElement = element.querySelector<HTMLElement>("cdk-virtual-scroll-viewport") ?? element;
    const edge: number = RightEdge.insideOf(element, RightEdge.contentInset());
    const missesOf = (): readonly string[] => [...RightEdge.missesOf(element, edge, [".toolbar .field", ".header > .cell:last-child"]),
      ...[...element.querySelectorAll("[role=option]")].flatMap((_, index) => RightEdge.missesOf(element, edge, [`[role=option]:nth-child(${String(index + 1)}) > .cell:last-child`]))];
    const without: readonly unknown[] = [list.offsetWidth - list.clientWidth, missesOf()];
    list.style.borderRight = "0.375rem solid transparent";
    await Wait.until(() => missesOf().length === 0);

    expect([list.scrollHeight > list.clientHeight, without, list.offsetWidth - list.clientWidth, missesOf()]).toEqual([true, [0, []], 6, []]);
  });

  it.each(AppearanceFixture.modes)("fills a short list's rows to the panel's edge, the header's date and"
    + " every row's the content padding inside it, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": graph.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "60rem";
    element.style.height = "20rem";
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length === 2);
    const list: HTMLElement = element.querySelector<HTMLElement>("cdk-virtual-scroll-viewport") ?? element;
    const fills: readonly number[] = [...element.querySelectorAll("[role=option]")].map(t => Math.abs(t.getBoundingClientRect().right - RightEdge.insideOf(element, 0)));

    expect([list.offsetWidth - list.clientWidth, fills.every(t => t < 0.5), RightEdge.missesOf(element, RightEdge.insideOf(element, RightEdge.contentInset()),
      [".toolbar .field", ".header > .cell:last-child", "[role=option] > .cell:last-child", "[role=option]:nth-child(2) > .cell:last-child"])]).toEqual([0, true, []]);
  });

  it("draws its toolbars as one kit toolbar, labeled while wide, moving toolbars that don't fit into a More menu that runs them, nothing overlapping", async () => {
    const status: GitStatus = GitFixtures.status([], new StatusUpstream("origin/main", 2, 0, false), { remote: new GitRemote("origin", "github.com", "example-owner/git", RemoteTransport.Https, undefined, "address") });
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.push": null, "git.status": status.toJson(), "git.graph": graph.toJson()
    });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.height = "20rem";
    const rem = (pixels: number): number => pixels / parseFloat(getComputedStyle(document.documentElement).fontSize);
    const box = (selector: string): DOMRect => element.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
    const groups = (): readonly string[] => [...element.querySelectorAll(".group")].map(t => t.getAttribute("aria-label") ?? "");
    const labeled = (): boolean => box("[data-action=UndoCommit]").width > 1.5 * box("[data-action=UndoCommit]").height;
    const layoutAsync = async (width: string, fits: (count: number) => boolean, isLabeled: boolean): Promise<readonly unknown[]> => {
      element.style.width = width;
      await untilAsync(element, () => fits(groups().length) && (!Object.isNull(element.querySelector(".more"))) === groups().length < 4 && labeled() === isLabeled);
      const ends: readonly DOMRect[] = [...element.querySelectorAll(".actions > *")].map(t => t.getBoundingClientRect());
      const last: DOMRect = ends[ends.length - 1] ?? new DOMRect();
      return [
        groups(),
        !Object.isNull(element.querySelector(".more")),
        ends.every((t, index) => index === 0 || t.left >= (ends[index - 1]?.right ?? 0)),
        rem(box(".field").left - last.right) >= 0.25 && rem(box(".toolbar").right - box(".field").right) === RightEdge.contentInset()
      ];
    };
    const unavailable = (action: string): boolean => element.querySelector(`.actions [data-action="${action}"]`)?.getAttribute("aria-disabled") === "true";
    await untilAsync(element, () => !unavailable("Push"));
    const all = (count: number): boolean => count === 4;
    const wide = await layoutAsync("80rem", all, true);
    const widths: readonly number[] = [rem(box("[data-action=Pull]").width), rem(box("[data-action=Pull]").height)];
    const middle = await layoutAsync("40rem", all, false);
    const narrowName: string | null | undefined = element.querySelector("[data-action=Push]")?.getAttribute("aria-label");
    const iconWidths: readonly number[] = [rem(box("[data-action=Pull]").width), rem(box("[data-action=Fetch]").width)];
    const redo: Element | null = element.querySelector("[data-action=Redo]");
    const narrow = await layoutAsync("14rem", count => count === 1, false);
    const before: number = context.callsOf("requestAsync").filter(t => t[0] === "git.push").length;
    element.querySelector<HTMLElement>(".more")?.click();
    await untilAsync(document.body, () => document.querySelectorAll("button[nol-menu-item]").length > 0);
    const items: readonly (readonly unknown[])[] = [...document.querySelectorAll<HTMLButtonElement>("button[nol-menu-item]")]
      .map(t => [t.getAttribute("data-action"), t.getAttribute("aria-disabled") === "true"]);
    const itemName: string = document.querySelector("button[nol-menu-item][data-action=Push]")?.textContent ?? "";
    document.querySelector<HTMLElement>("button[nol-menu-item][data-action=Push]")?.click();
    await GitFixtures.untilAsync(() => context.callsOf("requestAsync").filter(t => t[0] === "git.push").length > before);
    const wider = await layoutAsync("80rem", all, true);

    expect([element.querySelector(".actions")?.getAttribute("role"), element.querySelector(".actions")?.getAttribute("aria-label")]).toEqual(["toolbar", "History actions"]);
    expect(wide).toEqual([["Undo", "Sync", "Branch", "Terminal"], false, true, true]);
    expect(widths[0]).toBeGreaterThan(widths[1] ?? 0);
    expect(middle).toEqual([["Undo", "Sync", "Branch", "Terminal"], false, true, true]);
    expect([iconWidths[0], redo]).toEqual([iconWidths[1], null]);
    expect(narrow).toEqual([["Undo"], true, true, true]);
    expect(items).toEqual([["Fetch", false], ["Pull", false], ["Push", false], ["Branch", false], ["Stash", true], ["Terminal", false]]);
    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.push").map(t => t[1])).toEqual([{ folder: GitFixtures.folder, basedOn: "f1", seen: GitSeenRepository.withRemoteOf(status).toJson() }]);
    expect(wider).toEqual([["Undo", "Sync", "Branch", "Terminal"], false, true, true]);
    expect([element.querySelector("[data-action=Push]")?.getAttribute("aria-label"), unavailable("Fetch"), unavailable("Stash")]).toEqual(["Push 2", false, true]);
    expect([narrowName, itemName.includes("Push 2 commits to origin/main")]).toEqual(["Push 2 commits to origin/main", true]);
  });

  it("draws about 40 rows past the view, so a fast scroll finds them drawn", async () => {
    const many: GitGraph = new GitGraph(Array.from({ length: 200 }, (_, index) => new GitGraphCommit(
      new GitCommit(index.toString(16).padStart(40, "0"), index === 199 ? [] : [(index + 1).toString(16).padStart(40, "0")], "Sample Author", "2026-11-06T17:30:00Z",
        `Commit ${index}`), "author@example.com", index === 0 ? [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")] : [])), false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": many.toJson() });
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.height = "20rem";
    await untilAsync(element, () => element.querySelectorAll("[role=option]").length > 30);

    expect(element.querySelectorAll("[role=option]").length).toBeGreaterThanOrEqual(50);
  });
  describe("for a folder that isn't a repository", () => {
    const notRepository = GitFixtures.failure(FailureCode.NotRepository, null, "This folder isn't inside a git repository with a working tree.");
    const renderAsync = async (scan: JsonValue | Error): Promise<RenderedHistory> => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": notRepository, "git.graph": notRepository, "git.scanRepositories": scan,
        "git.branches": GitFixtures.branches("main", ["main"]).toJson() });
      GitFixtures.setUp(context);
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", "/work/group");
      fixture.autoDetectChanges();
      return new RenderedHistory(fixture.nativeElement, context);
    };
    const scansOf = (history: RenderedHistory): number => history.context.callsOf("requestAsync").filter(t => t[0] === "git.scanRepositories").length;
    const textOf = (history: RenderedHistory): string => history.element.querySelector(".empty .text")?.textContent?.trim() ?? "";

    it("looks once for the repositories under it, offers them, keeps the ticked ones among the repositories opened lately and opens each in a tab of its own, never keeping the folder", async () => {
      onTestFinished(() => GitRecentRepositories.forget(new Set(["/work/group", "/work/group/api", "/work/group/site"])));
      const history: RenderedHistory = await renderAsync(new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/site"]).toJson());
      const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".open")?.click();
      await untilAsync(document.body, () => dialogs().length === 0);
      const reads = (): number => history.context.callsOf("requestAsync").filter(t => t[0] === "git.graph").length;
      history.context.raiseEvent(GitNames.changedEvent, new GitChanged("/work/group").toJson());
      await untilAsync(document.body, () => reads() === 2);
      await Wait.until(() => history.context.callsOf("openDocument").length === 2);
      TestBed.inject(ApplicationRef).tick();
      const opened: readonly unknown[] = history.context.callsOf("openDocument").map(t => [t[0], t[1]]);

      expect([scansOf(history), dialogs().length, textOf(history), GitRecentRepositories.recent().filter(t => t.startsWith("/work/group")), opened])
        .toEqual([1, 0, "This folder, /work/group, isn't inside a Git repository. Choose from the repositories under it.", ["/work/group/site", "/work/group/api"],
          [[Resources.historyDocumentName, "/work/group/api"], [Resources.historyDocumentName, "/work/group/site"]]]);
    });

    it("offers the repositories found again from its empty state once the dialog was cancelled, with no second look", async () => {
      const history: RenderedHistory = await renderAsync(new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson());
      const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
      await untilAsync(document.body, () => dialogs().length === 0 && history.element.querySelector(".open-found") !== null);
      const button: HTMLButtonElement | null = history.element.querySelector<HTMLButtonElement>(".open-found");
      button?.focus();
      button?.click();
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".open")?.click();
      await untilAsync(document.body, () => dialogs().length === 0);
      await Wait.until(() => document.activeElement === button && history.context.callsOf("openDocument").length === 1);
      onTestFinished(() => GitRecentRepositories.forget(new Set(["/work/group/api"])));

      expect([scansOf(history), history.context.callsOf("openDocument").map(t => [t[0], t[1]]), button?.isConnected, document.activeElement === button])
        .toEqual([1, [[Resources.historyDocumentName, "/work/group/api"]], true, true]);
    });

    it("opens no dialog once its tab closed before the check of the repositories found answered", async () => {
      const answers = { ...GitFixtures.watching, "git.status": notRepository, "git.graph": notRepository, "git.branches": GitFixtures.branches("main", ["main"]).toJson(),
        "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson() };
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const waiting: (() => void)[] = [];
      let answered: number = 0;
      context.answer("requestAsync", async (method: string) => {
        if (method === "git.branches") {
          await new Promise<void>(resolve => waiting.push(resolve));
          answered++;
        }
        return GitFixtures.answerFor(answers, method);
      });
      GitFixtures.setUp(context);
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", "/work/group");
      fixture.autoDetectChanges();
      const element: HTMLElement = fixture.nativeElement;
      const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
      await untilAsync(document.body, () => dialogs().length === 0 && element.querySelector(".open-found") !== null);
      element.querySelector<HTMLButtonElement>(".open-found")?.click();
      await Wait.until(() => waiting.length === 1);
      fixture.destroy();
      for (const open of waiting.splice(0))
        open();
      await Wait.until(() => answered === 1);
      await Wait.drainedAsync();

      expect([dialogs().length, context.callsOf("openDocument").length]).toEqual([0, 0]);
    });

    it("offers nothing again once every repository it found is gone, says none is under the folder, and moves the focus to Initialize repository", async () => {
      const history: RenderedHistory = await renderAsync(new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson());
      const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
      await untilAsync(document.body, () => dialogs().length === 0 && history.element.querySelector(".open-found") !== null);
      history.context.answer("requestAsync", async (method: string) => {
        if (method === "git.branches")
          throw GitFixtures.failure(FailureCode.NotRepository);
        return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": notRepository, "git.graph": notRepository }, method);
      });
      const button: HTMLButtonElement | null = history.element.querySelector<HTMLButtonElement>(".open-found");
      button?.focus();
      button?.click();
      await untilAsync(document.body, () => history.element.querySelector(".open-found") === null);
      const init: HTMLElement | null = history.element.querySelector<HTMLElement>(".init-here");
      await Wait.until(() => document.activeElement === init);

      expect([scansOf(history), dialogs().length, textOf(history), history.context.callsOf("openDocument").length, document.activeElement === init]).toEqual([1, 0,
        "This folder, /work/group, isn't inside a Git repository, and no folder under it holds one. Open a folder inside a repository, or initialize one here.", 0, true]);
    });

    it.each([
      [new GitRepositoryScan(ScanEnd.Complete, []).toJson(), "This folder, /work/group, isn't inside a Git repository, and no folder under it holds one. Open a folder inside a repository, or initialize one here."],
      [new GitRepositoryScan(ScanEnd.FolderLimit, []).toJson(), "This folder, /work/group, isn't inside a Git repository, and none of the first 10,000 folders under it holds one. Open a folder further down, or one inside a repository."],
      [new GitRepositoryScan(ScanEnd.Unreadable, []).toJson(), "This folder, /work/group, isn't inside a Git repository, and Git can't read the folders under it. Open a folder inside a repository."],
      [GitFixtures.failure(FailureCode.Git, null, "It broke."), "This folder, /work/group, isn't inside a Git repository. Open a folder inside a repository, or use Add repository on the Dashboard to look for the ones under it."]
    ])("says in its one sentence how the look under it ended, offering nothing: %j", async (scan, text) => {
      const history: RenderedHistory = await renderAsync(scan);
      await untilAsync(history.element, () => scansOf(history) === 1 && textOf(history) === text);

      expect([document.querySelectorAll("nol-git-repository-scan-dialog").length, history.element.querySelectorAll(".open-found").length, GitRecentRepositories.recent().includes("/work/group")])
        .toEqual([0, 0, false]);
    });

    it("drops a look's answer for a folder it no longer shows, so a page moved to another folder or closed mid-look opens no dialog", async () => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const held: GitHeldRequests = new GitHeldRequests(context, ["git.scanRepositories"], { ...GitFixtures.watching, "git.status": notRepository, "git.graph": notRepository });
      GitFixtures.setUp(context);
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", "/work/group");
      fixture.autoDetectChanges();
      const history: RenderedHistory = new RenderedHistory(fixture.nativeElement, context);
      await untilAsync(history.element, () => scansOf(history) === 1 && textOf(history).endsWith("…"));
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => scansOf(history) === 2 && textOf(history).includes("/work/other"));
      const dialogs = (): number => document.querySelectorAll("nol-git-repository-scan-dialog").length;
      await held.answerAsync("git.scanRepositories", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson());
      await Wait.drainedAsync();
      const moved: readonly unknown[] = [textOf(history), dialogs()];
      fixture.destroy();
      await held.answerAsync("git.scanRepositories", new GitRepositoryScan(ScanEnd.Complete, ["/work/other/site"]).toJson());
      await Wait.drainedAsync();

      expect([moved, dialogs()]).toEqual([["This folder, /work/other, isn't inside a Git repository. Looking for repositories under it…", 0], 0]);
    });

    const initAnswers = (initialized: () => boolean): Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>> => ({ ...GitFixtures.watching,
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(), "git.status": () => initialized() ? GitFixtures.status().toJson() : notRepository,
      "git.graph": () => initialized() ? graph.toJson() : notRepository });
    const renderHeldAsync = async (): Promise<[RenderedHistory, GitHeldRequests, ComponentFixture<GitHistoryComponent>]> => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const held: GitHeldRequests = new GitHeldRequests(context, ["git.init"], initAnswers(() => false));
      GitFixtures.setUp(context);
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", "/work/group");
      fixture.autoDetectChanges();
      const history: RenderedHistory = new RenderedHistory(fixture.nativeElement, context);
      await untilAsync(history.element, () => textOf(history).endsWith("initialize one here."));
      return [history, held, fixture];
    };
    const callsOf = (history: RenderedHistory, method: string): readonly unknown[] => history.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);

    it("initializes the folder from its empty state, once however often it's clicked, then watches it and shows its history even when that watch fails", async () => {
      onTestFinished(() => GitRecentRepositories.forget(new Set(["/work/group"])));
      let initialized: boolean = false;
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      GitFixtures.answerWith(context, { ...initAnswers(() => initialized), "git.init": () => {
        initialized = true;
        return null;
      }, "git.watch": () => initialized ? GitFixtures.failure(FailureCode.Git, null, "Watch broke.") : notRepository });
      GitFixtures.setUp(context);
      const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      fixture.componentRef.setInput("instance", "/work/group");
      fixture.autoDetectChanges();
      const history: RenderedHistory = new RenderedHistory(fixture.nativeElement, context);
      await untilAsync(history.element, () => textOf(history).endsWith("initialize one here."));
      const label: string = history.element.querySelector(".init-here")?.textContent?.trim() ?? "";
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      await untilAsync(history.element, () => history.element.querySelectorAll("[role=option]").length > 0);

      expect([label, callsOf(history, "git.init"), callsOf(history, "git.watch"), history.element.querySelectorAll(".empty").length])
        .toEqual(["Initialize repository", [{ folder: "/work/group" }], [{ folder: "/work/group" }, { folder: "/work/group" }], 0]);
    });

    it("shows Initialize busy while git starts the repository, and reports a failed init, keeping the empty state", async () => {
      const [history, held] = await renderHeldAsync();
      const handled: string[] = [];
      vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));
      const button = (): HTMLButtonElement | null => history.element.querySelector<HTMLButtonElement>(".init-here");
      button()?.click();
      await untilAsync(history.element, () => button()?.getAttribute("aria-busy") === "true");
      const busy: readonly unknown[] = [button()?.getAttribute("aria-disabled"), button()?.disabled];
      await held.answerAsync("git.init", GitFixtures.failure(FailureCode.Git, null, "It broke."));
      await untilAsync(history.element, () => button()?.getAttribute("aria-busy") === "false");

      expect([busy, handled.map(t => t.includes("It broke.")), callsOf(history, "git.graph").length, history.element.querySelectorAll(".empty").length])
        .toEqual([["true", false], [true], 1, 1]);
    });

    it("reads nothing more once the page moved to another folder before the init answered", async () => {
      const [history, held, fixture] = await renderHeldAsync();
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      await Wait.until(() => callsOf(history, "git.init").length === 1);
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => textOf(history).includes("/work/other"));
      const reads: number = callsOf(history, "git.graph").length;
      await held.answerAsync("git.init", null);
      await Wait.drainedAsync();

      expect([callsOf(history, "git.graph").length - reads, callsOf(history, "git.watch")]).toEqual([0, [{ folder: "/work/group" }, { folder: "/work/other" }]]);
    });

    it("watches the folder once when the page left it and came back while the init ran, so closing it unwatches every watch", async () => {
      const [history, held, fixture] = await renderHeldAsync();
      const count = (method: string): number => callsOf(history, method).filter(t => Object.isObject(t) && "folder" in t && t.folder === "/work/group").length;
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      await Wait.until(() => callsOf(history, "git.init").length === 1);
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => textOf(history).includes("/work/other"));
      fixture.componentRef.setInput("instance", "/work/group");
      await untilAsync(history.element, () => textOf(history).includes("/work/group"));
      const reads: number = callsOf(history, "git.graph").length;
      await held.answerAsync("git.init", null);
      await Wait.until(() => callsOf(history, "git.graph").length > reads);
      fixture.destroy();
      await Wait.until(() => count("git.unwatch") === 2);

      expect([count("git.watch"), count("git.unwatch")]).toEqual([2, 2]);
    });

    it("watches the folder again after the init when the watch sent on coming back to it during the init is refused, so it follows the new repository", async () => {
      const [history, , fixture] = await renderHeldAsync();
      const held: GitHeldRequests = new GitHeldRequests(history.context, ["git.init", "git.watch"], initAnswers(() => false));
      const count = (method: string): number => callsOf(history, method).filter(t => Object.isObject(t) && "folder" in t && t.folder === "/work/group").length;
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      await Wait.until(() => callsOf(history, "git.init").length === 1);
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => textOf(history).includes("/work/other"));
      fixture.componentRef.setInput("instance", "/work/group");
      await untilAsync(history.element, () => textOf(history).includes("/work/group") && count("git.watch") === 2);
      await held.answerAsync("git.init", null);
      await held.answerAsync("git.watch", null);
      await held.answerAsync("git.watch", notRepository);
      await held.answerAsync("git.watch", null);
      fixture.destroy();
      await Wait.until(() => count("git.unwatch") === 2);

      expect([count("git.watch"), count("git.unwatch")]).toEqual([3, 2]);
    });

    it.each([
      ["accepted", null],
      ["refused", notRepository]
    ])("watches the folder no more once the page left it while the init's watch waited on the one sent on coming back, which is then %s", async (_name, answer) => {
      const [history, , fixture] = await renderHeldAsync();
      const held: GitHeldRequests = new GitHeldRequests(history.context, ["git.init", "git.watch"], initAnswers(() => false));
      const count = (method: string): number => callsOf(history, method).filter(t => Object.isObject(t) && "folder" in t && t.folder === "/work/group").length;
      history.element.querySelector<HTMLButtonElement>(".init-here")?.click();
      await Wait.until(() => callsOf(history, "git.init").length === 1);
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => textOf(history).includes("/work/other"));
      fixture.componentRef.setInput("instance", "/work/group");
      await untilAsync(history.element, () => textOf(history).includes("/work/group") && count("git.watch") === 2);
      await held.answerAsync("git.init", null);
      await Wait.drainedAsync();
      fixture.componentRef.setInput("instance", "/work/other");
      await untilAsync(history.element, () => textOf(history).includes("/work/other") && count("git.unwatch") === 2);
      await held.answerAsync("git.watch", null);
      await held.answerAsync("git.watch", answer);
      await Wait.drainedAsync();

      expect([count("git.watch"), count("git.unwatch")]).toEqual([2, 2]);
    });

    it.each(AppearanceFixture.modes)("draws Initialize repository under the message's text, on its edge, one row gap below it, and Open the repositories found… after it on its row, in %s mode", async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      onTestFinished(() => AppearanceFixture.reset());
      const history: RenderedHistory = await renderAsync(new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson());
      const element: HTMLElement = history.element;
      element.style.width = "60rem";
      const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
      await untilAsync(document.body, () => dialogs().length === 1);
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
      await untilAsync(document.body, () => dialogs().length === 0 && element.querySelector(".open-found") !== null);
      const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const box = (selector: string): DOMRect => (element.querySelector(selector) ?? element).getBoundingClientRect();
      const gap: number = parseFloat(getComputedStyle(element.querySelector(".empty") ?? element).rowGap);

      const between: number = parseFloat(getComputedStyle(element.querySelector(".empty .actions") ?? element).columnGap);

      expect([(box(".init-here").left - box(".empty .text").left) / rem, Math.round(box(".init-here").top - box(".empty .text").bottom) === Math.round(gap), gap > 0,
        (box(".open-found").left - box(".init-here").right) / rem === between / rem, box(".open-found").top === box(".init-here").top, between > 0,
        element.querySelectorAll(".empty button").length, element.querySelector(".empty button")?.classList.contains("init-here")]).toEqual([0, true, true, true, true, true, 2, true]);
    });

    it.each(AppearanceFixture.modes)("shows one calm message, no columns, no filter and Terminal as its only action, the message starting under the toolbar at its inset, in %s mode",
      async mode => {
        AppearanceFixture.apply(DefaultTheme.theme, mode);
        onTestFinished(() => AppearanceFixture.reset());
        const history: RenderedHistory = await renderAsync(new GitRepositoryScan(ScanEnd.Complete, []).toJson());
        const element: HTMLElement = history.element;
        element.style.width = "60rem";
        await untilAsync(element, () => textOf(history).endsWith("here."));
        const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const box = (selector: string): DOMRect => (element.querySelector(selector) ?? element).getBoundingClientRect();
        const probe: HTMLSpanElement = document.createElement("span");
        probe.style.color = "var(--nol-text-muted)";
        element.append(probe);
        const muted: string = getComputedStyle(probe).color;
        probe.remove();

        expect(getComputedStyle(element.querySelector(".empty-icon") ?? element).color).toBe(AppearanceFixture.readColor(DefaultTheme.theme, mode, "icon-color"));
        expect([element.querySelectorAll(".empty").length, element.querySelectorAll(".empty p, .empty h2").length, element.querySelectorAll(".header, [role=listbox], .note").length,
          [...element.querySelectorAll(".toolbar [data-action]")].map(t => t.getAttribute("data-action")), box(".field").width, getComputedStyle(element.querySelector(".empty .text") ?? element).color,
          (box(".empty").top - box(".toolbar").bottom) / rem, [box(".empty .heading").left, box(".empty .text").left].map(t => (t - element.getBoundingClientRect().left) / rem)])
          .toEqual([1, 2, 0, ["Terminal"], 0, muted, 0, [RightEdge.contentInset(), RightEdge.contentInset()]]);
      });
  });
});
