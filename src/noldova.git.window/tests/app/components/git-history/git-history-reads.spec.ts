/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type EnvironmentProviders, ErrorHandler, type Provider, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitCommit, GitCommitPath, GitCommitPaths, GitGraph, GitGraphCommit, GitGraphParams, GitRef, RefKind, StatusUpstream } from "@noldova/git.protocol";
import { AppearanceFixture, PointerFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitHistoryComponent } from "../../../../src/app/components/git-history/git-history.component.ts";
import { GitBranchView } from "../../../../src/app/models/git-branch-view.ts";
import { GitPendingSwitch } from "../../../../src/app/services/git-pending-switch.ts";
import { GitViewing } from "../../../../src/app/services/git-viewing.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";

class MountedHistory {
  public readonly fixture: ComponentFixture<GitHistoryComponent>;
  public readonly element: HTMLElement;
  public readonly handled: WritableSignal<string[]>;

  public constructor(fixture: ComponentFixture<GitHistoryComponent>, element: HTMLElement, handled: WritableSignal<string[]>) {
    this.fixture = fixture;
    this.element = element;
    this.handled = handled;
  }
}

class HistoryPage {
  public static readonly head: readonly GitRef[] = [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")];

  public static commitOf(id: string, parents: readonly string[], subject: string, refs: readonly GitRef[] = []): GitGraphCommit {
    return new GitGraphCommit(new GitCommit(id.repeat(40), parents.map(t => t.repeat(40)), "Sample Author", "2026-11-06T17:30:00Z", subject), "author@example.com", refs);
  }

  public static switchable(tags: readonly string[] = []): GitGraph {
    return new GitGraph([
      HistoryPage.commitOf("a", ["b"], "Second", [...HistoryPage.head, ...tags.map(t => new GitRef(RefKind.Tag, t))]),
      HistoryPage.commitOf("b", [], "First", [new GitRef(RefKind.Branch, "feature")])
    ], false);
  }

  public static untilAsync(element: HTMLElement, done: () => boolean): Promise<void> {
    if (done())
      return Promise.resolve();
    return new Promise<void>(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!done())
          return;
        observer.disconnect();
        resolve();
      });
      observer.observe(element, { attributes: true, characterData: true, childList: true, subtree: true });
    });
  }

  public static mount(context: FakeWindowPartContext, providers: readonly (Provider | EnvironmentProviders)[] = []): MountedHistory {
    GitFixtures.setUp(context, providers);
    const handled: WritableSignal<string[]> = signal<string[]>([]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.update(t => [...t, String(error)]));
    const fixture: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    return new MountedHistory(fixture, fixture.nativeElement, handled);
  }

  public static subjects(element: HTMLElement): string[] {
    return [...element.querySelectorAll("[role=option]")].map(t => (t.textContent ?? "").replace(/\s+/gu, " ").trim());
  }

  public static button(element: HTMLElement, action: string): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>(`.toolbar button[data-action="${action}"]`) ?? element.ownerDocument.createElement("button");
  }

  public static unavailable(element: HTMLElement, action: string): boolean {
    return HistoryPage.button(element, action).getAttribute("aria-disabled") === "true";
  }

  public static alert(element: HTMLElement): string {
    return element.querySelector("[role=alert]")?.textContent?.trim() ?? "";
  }

  public static graphCalls(context: FakeWindowPartContext): number {
    return context.callsOf("requestAsync").filter(t => t[0] === "git.graph").length;
  }

  public static pathCalls(context: FakeWindowPartContext): readonly unknown[] {
    return context.callsOf("requestAsync").filter(t => t[0] === "git.commitPaths").map(t => t[1]);
  }

  public static dims(element: HTMLElement): boolean[] {
    return [...element.querySelectorAll("[role=option]")].map(t => t.classList.contains("dim"));
  }

  public static filterBy(element: HTMLElement, text: string): void {
    const search: HTMLInputElement | null = element.querySelector<HTMLInputElement>("input[type=search]");
    if (Object.isNull(search))
      throw new Error("History shows no filter box.");
    search.value = text;
    search.dispatchEvent(new Event("input"));
  }
}

describe("GitHistoryComponent reads and writes", () => {
  const head: readonly GitRef[] = HistoryPage.head;
  const twoCommits: GitGraph = new GitGraph([HistoryPage.commitOf("a", ["b"], "Second", head), HistoryPage.commitOf("b", [], "First")], false);
  const oneCommit: GitGraph = new GitGraph([HistoryPage.commitOf("c", [], "Only", head)], false);

  it("reads again when its own folder changes but not another's, reports a watch that fails outside Git, and stops watching when it closes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: GitGraph = twoCommits;
    GitFixtures.answerWith(context, {
      "git.watch": new Error("watch broke"), "git.unwatch": GitFixtures.failure(FailureCode.Git), "git.status": GitFixtures.status().toJson(), "git.graph": () => shown.toJson()
    });
    const { fixture, element, handled } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);

    shown = oneCommit;
    context.raiseEvent("git.changed", { folder: "/work/other" });
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 1);
    fixture.destroy();

    expect([HistoryPage.graphCalls(context), handled(), context.callsOf("requestAsync").filter(t => t[0] === "git.unwatch").length]).toEqual([2, ["Error: watch broke"], 1]);
  });

  it("moves the selection with the arrow keys and shows the commit, ignores other keys, and dims rows the filter leaves out", async () => {
    onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": twoCommits.toJson(), "git.commitPaths": new GitCommitPaths([]).toJson()
    });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);
    const list: HTMLElement = element.querySelector<HTMLElement>("[role=listbox]") ?? element;
    const press = (key: string): KeyboardEvent => {
      const event: KeyboardEvent = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true });
      list.dispatchEvent(event);
      return event;
    };
    const selected = (): string => element.querySelector("[aria-selected=true]")?.textContent ?? "";

    const down: KeyboardEvent = press("ArrowDown");
    await HistoryPage.untilAsync(element, () => selected().includes("First"));
    const shown: string | undefined = GitViewing.commitOf(GitFixtures.folder)?.commit.commit.subject;
    press("ArrowDown");
    press("ArrowUp");
    await HistoryPage.untilAsync(element, () => selected().includes("Second"));
    const other: KeyboardEvent = press("a");
    const search: HTMLInputElement = element.querySelector<HTMLInputElement>("input[type=search]") ?? element.ownerDocument.createElement("input");
    search.value = "First";
    search.dispatchEvent(new Event("input"));
    await HistoryPage.untilAsync(element, () => !Object.isNull(element.querySelector("[role=option].dim")));

    expect([down.defaultPrevented, shown, other.defaultPrevented, [...element.querySelectorAll("[role=option]")].map(t => t.classList.contains("dim"))])
      .toEqual([true, "First", false, [true, false]]);
  });

  it("matches a commit by a path it changed, in any case, reading the paths once the filter has text and only for commits it hasn't read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: GitGraph = twoCommits;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": () => shown.toJson(),
      "git.commitPaths": () => new GitCommitPaths(shown.commits.map(t => new GitCommitPath(t.commit.id, [`src/${t.commit.subject} History.ts`]))).toJson()
    });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);
    const before: number = HistoryPage.pathCalls(context).length;

    HistoryPage.filterBy(element, "second history");
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "false,true");
    HistoryPage.filterBy(element, "SRC/FIRST");
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "true,false");
    shown = new GitGraph([...twoCommits.commits.slice(0, 1), HistoryPage.commitOf("b", ["c"], "First"), HistoryPage.commitOf("c", [], "Third")], false);
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    HistoryPage.filterBy(element, "third history");
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "true,true,false");
    shown = new GitGraph([HistoryPage.commitOf("d", ["a"], "Fourth"), ...shown.commits], false);
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    HistoryPage.filterBy(element, "fourth history");
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "false,true,true,true");

    expect([before, HistoryPage.pathCalls(context)]).toEqual([0, [{ limit: 2, skip: 0 }, { limit: 1, skip: 2 }, { limit: 1, skip: 0 }].map(t => ({ folder: GitFixtures.folder, ...t }))]);
  });

  it("asks once more for a commit an answer left out, and then matches it by its other fields", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: GitGraph = twoCommits;
    const left: string = "b".repeat(40);
    const answer: (params: GitGraphParams) => JsonValue = params => new GitCommitPaths(shown.commits.slice(params.skip, params.skip + params.limit)
      .filter(t => t.commit.id !== left).map(t => new GitCommitPath(t.commit.id, ["src/history.ts"]))).toJson();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": () => shown.toJson(),
      "git.commitPaths": () => answer(GitGraphParams.fromJson(HistoryPage.pathCalls(context).at(-1) ?? null))
    });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);

    HistoryPage.filterBy(element, "history");
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "false,true");
    shown = new GitGraph([HistoryPage.commitOf("d", ["a"], "Fourth"), ...twoCommits.commits], false);
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "false,false,true");

    expect(HistoryPage.pathCalls(context)).toEqual([{ limit: 2, skip: 0 }, { limit: 1, skip: 1 }, { limit: 1, skip: 0 }].map(t => ({ folder: GitFixtures.folder, ...t })));
  });

  it("drops the paths read for a folder it has left, reports a paths read that fails outside Git, and reads on past it without asking again", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: GitGraph = twoCommits;
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commitPaths"], {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": () => shown.toJson()
    });
    const matching: GitCommitPaths = new GitCommitPaths(twoCommits.commits.map(t => new GitCommitPath(t.commit.id, ["src/history.ts"])));
    const { fixture, element, handled } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);

    HistoryPage.filterBy(element, "history");
    const left: (answer: JsonValue | Error) => void = await held.nextAsync("git.commitPaths");
    fixture.componentRef.setInput("instance", "/work/other");
    await held.answerAsync("git.commitPaths", matching.toJson());
    left(matching.toJson());
    await fixture.whenStable();
    const kept: string = HistoryPage.dims(element).join();
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    await held.answerAsync("git.commitPaths", new Error("paths broke"));
    await GitFixtures.untilAsync(() => handled().length > 0);
    shown = new GitGraph([HistoryPage.commitOf("d", ["a"], "Fourth"), ...twoCommits.commits], false);
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await held.answerAsync("git.commitPaths", new GitCommitPaths([new GitCommitPath("d".repeat(40), ["src/history.ts"])]).toJson());
    await HistoryPage.untilAsync(element, () => HistoryPage.dims(element).join() === "false,true,true");

    expect([kept, HistoryPage.pathCalls(context), handled()]).toEqual(["true,true", [
      ...[GitFixtures.folder, "/work/other", GitFixtures.folder].map(folder => ({ folder, limit: 2, skip: 0 })), { folder: GitFixtures.folder, limit: 1, skip: 0 }
    ], ["Error: paths broke"]]);
  });

  it("draws a merge's second parent as a curve into its lane", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(),
      "git.graph": new GitGraph([HistoryPage.commitOf("a", ["b", "c"], "Merge", head), HistoryPage.commitOf("b", ["d"], "Main side"), HistoryPage.commitOf("c", ["d"], "Side"), HistoryPage.commitOf("d", [], "Start")], false).toJson()
    });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 4);
    const paths: string[] = [...element.querySelectorAll("path")].map(t => t.getAttribute("d") ?? "");

    expect([paths.some(t => t.includes("C")), paths.some(t => t.includes("V"))]).toEqual([true, true]);
  });

  it("fetches, pulls and pushes on the status it read, runs one write at a time, and posts Git's refusal as an error notification titled by the action, with no line in the view, but reports a failure outside Git", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.push", "git.pull", "git.fetch"], {
      ...GitFixtures.watching, "git.graph": twoCommits.toJson(), "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)).toJson()
    });
    const { element, handled } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Push"));

    HistoryPage.button(element, "Push").click();
    HistoryPage.button(element, "Push").click();
    await held.answerAsync("git.push", GitFixtures.failure(FailureCode.Git, null, "Push refused.", null, "c1"));
    await HistoryPage.untilAsync(element, () => context.callsOf("postNotificationAsync").length === 1 && !HistoryPage.unavailable(element, "Pull"));
    const refusedAlert: string = HistoryPage.alert(element);
    HistoryPage.button(element, "Pull").click();
    await HistoryPage.untilAsync(element, () => HistoryPage.unavailable(element, "Fetch"));
    await held.answerAsync("git.pull", null);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Fetch"));
    HistoryPage.button(element, "Fetch").click();
    await HistoryPage.untilAsync(element, () => HistoryPage.unavailable(element, "Push"));
    await held.answerAsync("git.fetch", null);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Push"));
    HistoryPage.button(element, "Push").click();
    await held.answerAsync("git.push", new Error("push broke"));
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Push"));
    await GitFixtures.untilAsync(() => handled().length > 0);
    const calls = context.callsOf("requestAsync");

    expect([calls.filter(t => t[0] === "git.push").length, calls.find(t => t[0] === "git.pull")?.[1], calls.find(t => t[0] === "git.fetch")?.[1], handled(), refusedAlert,
      HistoryPage.alert(element), context.callsOf("postNotificationAsync")])
      .toEqual([2, { folder: GitFixtures.folder, basedOn: "f1" }, { folder: GitFixtures.folder, basedOn: "f1" }, ["Error: push broke"], "", "",
        [[GitFixtures.failedNotice("Push", "Push refused.", [GitFixtures.showDetails("c1")])]]]);
  });

  it("undoes the last commit on the status it read", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.undoCommit": null, "git.graph": twoCommits.toJson(), "git.status": GitFixtures.status().toJson() });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "UndoCommit"));

    HistoryPage.button(element, "UndoCommit").click();
    await GitFixtures.untilAsync(() => context.callsOf("requestAsync").some(t => t[0] === "git.undoCommit"));

    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.undoCommit").map(t => t[1])).toEqual([{ folder: GitFixtures.folder, basedOn: "f1" }]);
  });

  it.each([
    ["no commit", GitFixtures.status([], null, { head: null }), true, "The branch has no commit yet."],
    ["the last commit on the upstream", GitFixtures.status([], new StatusUpstream("origin/main", 0, 2, false)), true,
      "The last commit is already on the branch's upstream, so undoing it would change pushed history."],
    ["a commit ahead of the upstream", GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)), false, "Undo commit"],
    ["an upstream that's gone", GitFixtures.status([], new StatusUpstream("origin/main", 0, 0, true)), false, "Undo commit"]
  ] as const)("holds Undo commit only with no commit or once the last commit is on the upstream, saying why in its tooltip: %s", async (_case, status, isHeld, tooltip) => {
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    const shown = (): string => document.querySelector("nol-tooltip")?.textContent?.trim() ?? "";
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.graph": twoCommits.toJson(), "git.status": status.toJson() });
    const { element } = HistoryPage.mount(context, [TooltipFixture.atOnce]);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Fetch"));

    await PointerFixture.hoverAsync(HistoryPage.button(element, "UndoCommit"));
    await HistoryPage.untilAsync(document.body, () => shown() !== "");

    expect([HistoryPage.unavailable(element, "UndoCommit"), shown()]).toEqual([isHeld, tooltip]);
  });

  it("stashes the changes with their untracked files on the status it read, and holds Stash while the folder has none", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let changed: boolean = false;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.stash": null, "git.graph": twoCommits.toJson(),
      "git.status": () => (changed ? GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]) : GitFixtures.status()).toJson()
    });
    const { element } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Fetch"));
    const clean: boolean = HistoryPage.unavailable(element, "Stash");

    changed = true;
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Stash"));
    HistoryPage.button(element, "Stash").click();
    await GitFixtures.untilAsync(() => context.callsOf("requestAsync").some(t => t[0] === "git.stash"));

    expect([clean, context.callsOf("requestAsync").filter(t => t[0] === "git.stash").map(t => t[1])])
      .toEqual([true, [{ folder: GitFixtures.folder, message: null, includeUntracked: true, basedOn: "f1" }]]);
  });

  it("opens a terminal in its folder through the terminal module's command while a write runs, and reports one the window couldn't open", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.fetch"], {
      ...GitFixtures.watching, "git.graph": twoCommits.toJson(), "git.status": GitFixtures.status().toJson()
    });
    let refused: boolean = false;
    context.answer("runCommandAsync", () => refused ? Promise.reject(new Error("No terminal module.")) : Promise.resolve(null));
    const { element, handled } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Fetch"));

    HistoryPage.button(element, "Fetch").click();
    const settle = await held.nextAsync("git.fetch");
    await HistoryPage.untilAsync(element, () => HistoryPage.unavailable(element, "Fetch"));
    const during: boolean = HistoryPage.unavailable(element, "Terminal");
    HistoryPage.button(element, "Terminal").click();
    settle(null);
    refused = true;
    HistoryPage.button(element, "Terminal").click();
    await GitFixtures.untilAsync(() => handled().length > 0);

    expect([during, context.callsOf("runCommandAsync")]).toEqual([false, [["terminal.new", { folder: GitFixtures.folder }], ["terminal.new", { folder: GitFixtures.folder }]]]);
    expect(handled()).toEqual(["Error: No terminal module."]);
  });

  it("asks a new branch's name from Branch, creates it on the status it read, and creates none when cancelled", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.createBranch": null, "git.graph": twoCommits.toJson(), "git.status": GitFixtures.status().toJson() });
    const { fixture, element } = HistoryPage.mount(context);
    const dialog = (): HTMLElement | null => document.querySelector("nol-git-bulk-branch-dialog");
    const part = <T extends HTMLElement>(selector: string): T => {
      const found: T | null | undefined = dialog()?.querySelector<T>(selector);
      if (Object.isNullOrUndefined(found))
        throw new Error(`The dialog has no ${selector}.`);
      return found;
    };
    const created = (): readonly unknown[] => context.callsOf("requestAsync").filter(t => t[0] === "git.createBranch").map(t => t[1]);
    await HistoryPage.untilAsync(element, () => !HistoryPage.unavailable(element, "Branch"));

    HistoryPage.button(element, "Branch").click();
    await GitFixtures.untilAsync(() => !Object.isNull(dialog()));
    part<HTMLButtonElement>(".cancel").click();
    await GitFixtures.untilAsync(() => Object.isNull(dialog()));
    const cancelled: readonly unknown[] = created();
    HistoryPage.button(element, "Branch").click();
    await GitFixtures.untilAsync(() => !Object.isNull(dialog()));
    await fixture.whenStable();
    const field: HTMLInputElement = part<HTMLInputElement>(".name");
    field.value = "feature/kit";
    field.dispatchEvent(new Event("input"));
    fixture.detectChanges();
    part<HTMLButtonElement>(".create").click();
    await GitFixtures.untilAsync(() => created().length > 0);

    expect(cancelled).toEqual([]);
    expect(created()).toEqual([{ folder: GitFixtures.folder, name: "feature/kit", basedOn: "f1", seen: GitFixtures.seen() }]);
  });

  it("says when there are no commits, when Git refused the read and when the read was lost", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: JsonValue | Error = new GitGraph([], false).toJson();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": () => shown });
    const { element } = HistoryPage.mount(context);
    const note = (): string => element.querySelector(".note")?.textContent?.trim() ?? "";
    await HistoryPage.untilAsync(element, () => note() === "No commits yet.");

    shown = GitFixtures.failure(FailureCode.Git, null, "Not a repository.", null, "c1");
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => note() === "Not a repository.Show details");
    shown = GitFixtures.lost("Window closed.");
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => note() === "The history couldn't be read.");

    expect(note()).toBe("The history couldn't be read.");
  });

  it("draws the history when the status read fails outside Git, and reports that failure", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": new Error("status broke"), "git.graph": twoCommits.toJson() });
    const { element, handled } = HistoryPage.mount(context);
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);
    await GitFixtures.untilAsync(() => handled().length > 0);

    expect([handled(), HistoryPage.alert(element), HistoryPage.unavailable(element, "Pull")]).toEqual([["Error: status broke"], "", true]);
  });

  it("keeps only the newest read's history and status when older reads answer late", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.graph", "git.status"], GitFixtures.watching);
    const { element } = HistoryPage.mount(context);
    const status = (ahead: number): JsonValue => GitFixtures.status([], new StatusUpstream("origin/main", ahead, 0, false)).toJson();
    await held.answerAsync("git.graph", twoCommits.toJson());
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);

    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await held.answerAsync("git.status", status(5));
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await held.answerAsync("git.graph", new GitGraph([HistoryPage.commitOf("e", [], "Late")], false).toJson());
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await held.answerAsync("git.graph", GitFixtures.failure(FailureCode.Git, null, "Late refusal."));
    await held.answerAsync("git.graph", oneCommit.toJson());
    await held.answerAsync("git.status", status(9));
    await held.answerAsync("git.status", status(9));
    await held.answerAsync("git.status", status(2));
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 1 && HistoryPage.button(element, "Push").getAttribute("aria-label") === "Push 2");

    expect([HistoryPage.subjects(element)[0]?.includes("Only"), HistoryPage.alert(element)]).toEqual([true, ""]);
  });

  it("keeps a branch switch's ring through a read, or a failed read, that began while the switch ran", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let shown: JsonValue | Error = HistoryPage.switchable().toJson();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.graph": () => shown });
    const { element } = HistoryPage.mount(context);
    const ring = (): number => [...element.querySelectorAll("[role=option]")].findIndex(t => !Object.isNull(t.querySelector("circle.ring")));
    await HistoryPage.untilAsync(element, () => ring() === 0);
    let open: () => void = () => undefined;
    const switching: Promise<void> = GitPendingSwitch.runAsync(GitFixtures.folder, "feature", () => new Promise<void>(resolve => {
      open = resolve;
    }));
    await HistoryPage.untilAsync(element, () => ring() === 1);

    shown = HistoryPage.switchable(["v2"]).toJson();
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => !Object.isNull(element.querySelector(".chip.ltag")));
    const kept: number = ring();
    shown = GitFixtures.failure(FailureCode.Git, null, "Busy.");
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await HistoryPage.untilAsync(element, () => HistoryPage.alert(element) === "Busy.");
    shown = HistoryPage.switchable().toJson();
    open();
    await switching;
    await HistoryPage.untilAsync(element, () => ring() === 0);

    expect(kept).toBe(1);
  });

  it("stops paging for a branch once the history ends without it, pages once while a page is out, drops a page a newer read overtook, and reports a page that fails outside Git", async () => {
    onTestFinished(() => GitViewing.branch.set(null));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.graph"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { fixture, element, handled } = HistoryPage.mount(context);
    const view = (branch: string): void => GitViewing.branch.set(new GitBranchView(GitFixtures.folder, branch, false));
    (await held.nextAsync("git.graph"))(new GitGraph(twoCommits.commits, true).toJson());
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 2);
    const overtaken: (answer: JsonValue | Error) => void = await held.nextAsync("git.graph");

    view("old1");
    view("old2");
    await fixture.whenStable();
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    const newer: (answer: JsonValue | Error) => void = await held.nextAsync("git.graph");
    overtaken(new GitGraph([HistoryPage.commitOf("f", [], "Dropped")], true).toJson());
    newer(new GitGraph([...twoCommits.commits, HistoryPage.commitOf("8", [], "Newer")], true).toJson());
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 3);
    (await held.nextAsync("git.graph"))(new Error("page broke"));
    await GitFixtures.untilAsync(() => handled().length > 0);
    view("old3");
    (await held.nextAsync("git.graph"))(new GitGraph([HistoryPage.commitOf("9", [], "Last")], false).toJson());
    await HistoryPage.untilAsync(element, () => HistoryPage.subjects(element).length === 4);
    await fixture.whenStable();

    expect([HistoryPage.graphCalls(context), HistoryPage.subjects(element).some(t => t.includes("Dropped")), handled()]).toEqual([5, false, ["Error: page broke"]]);
  });
});
