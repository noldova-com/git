/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type Type, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import {
  FailureCode, FileState, GitCommit, GitFileTexts, GitFolderParams, GitGraph, GitGraphCommit, GitJournal, GitPrediction, GitRef, GitRepositoryItems, type GitStatus, GitStatusParams,
  GitWorktrees, PredictionOutcome, RefKind, StatusUpstream
} from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitDiffDocumentComponent } from "../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitHistoryComponent } from "../../../src/app/components/git-history/git-history.component.ts";
import { GitRepositoryComponent } from "../../../src/app/components/git-repository/git-repository.component.ts";
import { GitViewComponent } from "../../../src/app/components/git-view/git-view.component.ts";
import { GitDiffTarget } from "../../../src/app/models/git-diff-target.ts";
import { GitForcePushOffer } from "../../../src/app/models/git-force-push-offer.ts";
import { GitFolder } from "../../../src/app/services/git-folder.ts";
import { GitViewStateService } from "../../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

// Two repositories with the same files, branches and commits, each with a fingerprint of its own, so a write that mixes them shows.
class TwoRepositories {
  public static readonly first: string = GitFixtures.folder;
  public static readonly second: string = "/work/other";
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public release: () => void = () => undefined;
  private readonly active: WritableSignal<boolean> = signal(true);
  private readonly holdsJournal: boolean;
  private holdsStatus: boolean = false;
  public isStatusHeld: boolean = false;

  public constructor(holdsJournal: boolean) {
    this.holdsJournal = holdsJournal;
    const head: GitGraphCommit = TwoRepositories.commitOf("a", ["b"], [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")]);
    const graph: GitGraph = new GitGraph([head, TwoRepositories.commitOf("b", ["c"], [new GitRef(RefKind.Branch, "feature")]),
      TwoRepositories.commitOf("c", [], [new GitRef(RefKind.Branch, "topic")])], false);
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching, "git.discard": null, "git.createBranch": null, "git.forcePush": null, "git.switchBranch": null, "git.merge": null,
      "git.journal": new GitJournal([]).toJson(), "git.graph": graph.toJson(), "git.predict": new GitPrediction(PredictionOutcome.Clean, []).toJson(),
      "git.fileTexts": new GitFileTexts("src/a.ts", "one\n", "two\n", false, false).toJson(), "git.branches": GitFixtures.branches("main", ["main"]).toJson(),
      "git.worktrees": new GitWorktrees([]).toJson(), "git.repositoryItems": new GitRepositoryItems([], [], [], false).toJson(), "git.remoteTracks": { tracks: [] }
    };
    GitFixtures.setUp(this.context, [{ provide: WindowPartTokens.activeDocument, useValue: this.active }]);
    this.context.answer("requestAsync", async (method: string, params: unknown): Promise<JsonValue> => {
      if (method === "git.discard" && this.refuses) {
        this.refuses = false;
        this.holdsStatus = true;
        throw GitFixtures.failure(FailureCode.Stale);
      }
      if (method === "git.status") {
        const { folder }: GitStatusParams = GitStatusParams.fromJson(params);
        if (this.holdsStatus && folder === TwoRepositories.first) {
          this.isStatusHeld = true;
          await new Promise<void>(resolve => this.release = resolve);
        }
        return this.statusOf(folder).toJson();
      }
      this.isSwitched ||= method === "git.switchBranch";
      if (method === "git.journal" && this.holdsJournal && GitFolderParams.fromJson(params).folder === TwoRepositories.first)
        await new Promise<void>(resolve => this.release = resolve);
      return GitFixtures.answerFor(answers, method);
    });
  }

  public clean: boolean = false;
  private isSwitched: boolean = false;
  // Refuses the next discard as stale, and holds the read of the first repository's status after it.
  public refuses: boolean = false;

  public statusOf(folder: string): GitStatus {
    const entries = ["src/a.ts", "src/b.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified));
    return GitFixtures.status(this.clean ? [] : entries, new StatusUpstream("origin/main", 1, 1, false, "c".repeat(40)), { fingerprint: `of ${folder}`,
      ...this.isSwitched ? { branch: "topic", head: "c".repeat(40) } : {} });
  }

  public mount<T>(component: Type<T>, instance: string | null = null): ComponentFixture<T> {
    const fixture: ComponentFixture<T> = TestBed.createComponent(component);
    if (!Object.isNull(instance))
      fixture.componentRef.setInput("instance", instance);
    fixture.autoDetectChanges();
    document.body.append(fixture.nativeElement);
    return fixture;
  }

  public async mountViewAsync(): Promise<GitViewStateService> {
    const fixture: ComponentFixture<GitViewComponent> = this.mount(GitViewComponent);
    const state: GitViewStateService = fixture.debugElement.injector.get(GitViewStateService);
    await Wait.until(() => !Object.isNull(document.querySelector(".body")) && !Object.isNull(state.status()));
    return state;
  }

  // The app shows the other repository, as when another chat comes to the front, and every view that follows it has read it.
  public async leaveAsync(): Promise<void> {
    const read = (): number => this.context.callsOf("requestAsync").filter(t => t[0] === "git.status").length;
    const before: number = read();
    this.active.set(false);
    onTestFinished(GitFolder.show(TwoRepositories.second));
    await Wait.until(() => GitFolder.folder() === TwoRepositories.second);
    TestBed.tick();
    if (this.follows)
      await Wait.until(() => read() > before);
    await Wait.drainedAsync();
  }

  // False where only a page of its own repository is mounted, such as a history.
  public follows: boolean = true;

  public writes(): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => ["git.discard", "git.createBranch", "git.forcePush", "git.switchBranch", "git.merge"].includes(String(t[0])));
  }

  public notices(): readonly unknown[] {
    return this.context.callsOf("postNotificationAsync").map(t => t[0]);
  }

  private static commitOf(id: string, parents: readonly string[], refs: readonly GitRef[]): GitGraphCommit {
    return new GitGraphCommit(new GitCommit(id.repeat(40), parents.map(t => t.repeat(40)), "Sample Author", "2026-11-06T17:30:00Z", id), "author@example.com", refs);
  }
}

describe("Git actions that ask before they write", () => {
  type Ask = (repositories: TwoRepositories) => Promise<void>;
  const first: string = TwoRepositories.first;
  const basedOn: string = `of ${first}`;
  const left: readonly unknown[] = [GitFixtures.warnedNotice("Discard: project", "Nothing changed, since the Git view shows another repository now. Show project in the Git view and try again.")];
  const pressAsync = async (selector: string): Promise<void> => {
    await Wait.until(() => !Object.isNull(document.querySelector(selector)));
    document.querySelector<HTMLElement>(selector)?.click();
  };
  const inView = (selector: string): Ask => async repositories => {
    await repositories.mountViewAsync();
    await pressAsync(selector);
  };
  const inDocument: Ask = async repositories => {
    const fixture: ComponentFixture<GitDiffDocumentComponent> = repositories.mount(GitDiffDocumentComponent, new GitDiffTarget(first, "src/a.ts", false).toInstance());
    const state: GitViewStateService = fixture.debugElement.injector.get(GitViewStateService);
    await Wait.until(() => !Object.isNull(state.status()) && !Object.isNull(document.querySelector("noldova-diff-editor")));
    await pressAsync(".more");
    await pressAsync("button[nol-menu-item][data-action=discard]");
  };
  const discards: readonly (readonly [string, Ask])[] = [
    ["Discard of a file", inView("[aria-label='Discard changes to src/a.ts']")], ["Discard of a folder", inView("[aria-label='Discard changes to src']")],
    ["Discard all", inView(".discard-all")], ["Discard in a file's diff", inDocument]
  ];
  const nameAsync = async (): Promise<void> => {
    await Wait.until(() => !Object.isNull(document.querySelector("nol-git-bulk-branch-dialog .name")));
    const field: HTMLInputElement | null = document.querySelector<HTMLInputElement>("nol-git-bulk-branch-dialog .name");
    if (Object.isNull(field))
      throw new Error("The dialog has no name.");
    field.value = "topic-2";
    field.dispatchEvent(new Event("input"));
    await Wait.until(() => document.querySelector<HTMLButtonElement>("nol-git-bulk-branch-dialog .create")?.disabled === false);
    await pressAsync("nol-git-bulk-branch-dialog .create");
  };
  const branch: readonly unknown[] = [["git.createBranch", { folder: first, name: "topic-2", basedOn, seen: GitFixtures.seen() }]];
  const asks: readonly (readonly [string, Ask, string, () => Promise<void>, readonly unknown[], readonly unknown[]])[] = [
    ...discards.map(([name, ask]) => [name, ask, "nol-git-discard-dialog", () => pressAsync("nol-git-discard-dialog .discard"), [], left] as const),
    ["New branch in the Git view", async t => void (await t.mountViewAsync()).newBranchAsync(), "nol-git-bulk-branch-dialog", nameAsync, branch, []],
    ["New branch in a history", async t => {
      t.follows = false;
      t.mount(GitHistoryComponent, first);
      await Wait.until(() => document.querySelector(".toolbar button[data-action=Branch]")?.getAttribute("aria-disabled") !== "true"
        && document.querySelectorAll(".chip").length > 0);
      await pressAsync(".toolbar button[data-action=Branch]");
    }, "nol-git-bulk-branch-dialog", nameAsync, branch, []],
    ["New branch on the repository page", async t => {
      t.mount(GitRepositoryComponent);
      await Wait.until(() => document.querySelector<HTMLButtonElement>(".new-branch")?.disabled === false);
      await pressAsync(".new-branch");
    }, "nol-git-bulk-branch-dialog", nameAsync, branch, []],
    ["Switch and merge in a history", async t => {
      t.follows = false;
      t.clean = true;
      t.mount(GitHistoryComponent, first);
      const chip = (name: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>(".chip")].find(u => u.querySelector(".ellipsis")?.textContent === name);
      await Wait.until(() => chip("feature")?.getAttribute("draggable") === "true");
      chip("feature")?.dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
      chip("topic")?.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true }));
      chip("topic")?.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true }));
      await pressAsync(".option.merge");
    }, "nol-git-switch-merge-dialog", () => pressAsync("nol-git-switch-merge-dialog .switch-merge"),
    [["git.switchBranch", { folder: first, name: "topic", basedOn, commit: "c".repeat(40) }], ["git.merge", { folder: first, id: "b".repeat(40), basedOn }]], []],
    ["Force push", async t => {
      const state: GitViewStateService = await t.mountViewAsync();
      const offer: GitForcePushOffer | null = GitForcePushOffer.of(first, state.status(), "to");
      if (Object.isNull(offer))
        throw new Error("The status offers no force push.");
      void state.offerForcePushAsync(offer);
    }, "nol-git-force-push-dialog", () => pressAsync("nol-git-force-push-dialog .force"), [],
    [GitFixtures.warnedNotice("Force push", "The branch, upstream or changes moved. Nothing was pushed. Check the Git view before pushing again.")]]
  ];

  it.each(asks)("never write to the repository shown by the time the person answers: %s", async (_name, ask, dialog, answerAsync, writes, notices) => {
    const repositories: TwoRepositories = new TwoRepositories(false);
    await ask(repositories);
    await Wait.until(() => !Object.isNull(document.querySelector(dialog)));

    await repositories.leaveAsync();
    await answerAsync();
    await Wait.until(() => Object.isNull(document.querySelector(dialog)) && repositories.writes().length + repositories.notices().length >= writes.length + notices.length);
    await Wait.drainedAsync();

    expect([repositories.writes(), repositories.notices()]).toEqual([writes, notices]);
  });

  it.each(discards)("ask nothing again once the view left the repository during the read after a refusal as stale: %s", async (_name, ask) => {
    const repositories: TwoRepositories = new TwoRepositories(false);
    await ask(repositories);
    await Wait.until(() => !Object.isNull(document.querySelector("nol-git-discard-dialog")));
    repositories.refuses = true;
    await pressAsync("nol-git-discard-dialog .discard");
    await Wait.until(() => repositories.isStatusHeld);

    await repositories.leaveAsync();
    repositories.release();
    await Wait.until(() => repositories.notices().length > 0 || !Object.isNull(document.querySelector("nol-git-discard-dialog")));

    expect([document.querySelector("nol-git-discard-dialog"), repositories.writes(), repositories.notices()])
      .toEqual([null, [["git.discard", expect.objectContaining({ folder: first, basedOn })]], left]);
  });

  it.each(discards)("ask nothing once the view left the repository during the read before the question: %s", async (_name, ask) => {
    const repositories: TwoRepositories = new TwoRepositories(true);
    await ask(repositories);

    await repositories.leaveAsync();
    repositories.release();
    await Wait.until(() => repositories.notices().length > 0 || !Object.isNull(document.querySelector("nol-git-discard-dialog")));

    expect([document.querySelector("nol-git-discard-dialog"), repositories.writes(), repositories.notices()]).toEqual([null, [], left]);
  });
});
