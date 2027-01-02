/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed, TestComponentRenderer } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { DatePattern, FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { CheckState, FileChangeKind, HostAccount, HostAccountEntry, HostAccountList, HostBuild, HostChanges, HostComment, HostItem, HostPerson, HostPolicy, HostPullRequest, HostPullRequestCommit, HostPullRequestCommits, HostPullRequestConflicts,
  HostPullRequestFile, HostPullRequestFiles,
  HostPullRequestThreads, HostPullRequestUpdate, HostPullRequestUpdates, HostReference, HostReviewer, HostSignIn, HostThread, HostWorkItemLink, HostWorkItemType, PolicyState, ReferenceKind,
  ReferenceState, RepositoryAccount, ThreadStatus, WorkItemCategory } from "@noldova/git.hosting.protocol";
import { DiffFile, DiffHunk, DiffLine, DiffTotals, FileChange, GitDiff, GitNames, GitPullParams, GitRemote,
  GitStatus, LineKind, RemoteTransport, StatusUpstream }
  from "@noldova/git.protocol";
import { GitFileLine, GitFolder, GitPullRequestFilesComponent, GitPullRequestThreadsComponent } from "@noldova/git.window";
import { provideMarkdown } from "@noldova/ui.components.angular/markdown";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { AzureDevOpsPullRequestComponent } from "../../../../src/app/components/azure-devops-pull-request/azure-devops-pull-request.component.ts";
import { AzureDevOpsPullRequestDetailComponent }
  from "../../../../src/app/components/azure-devops-pull-request-detail/azure-devops-pull-request-detail.component.ts";
import { AzureDevOpsAccountList } from "../../../../src/app/services/azure-devops-account-list.ts";
import { PullRequestPages } from "../../../../src/app/services/pull-request-pages.ts";
import { PullRequestSelection } from "../../../../src/app/services/pull-request-selection.ts";
import { ActionNotices } from "../../../fixtures/action-notices.fixture.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { SystemFixture } from "../../../fixtures/system.fixture.ts";
import { TimeFormatsFixture } from "../../../fixtures/time-formats.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

const REPOSITORY: string = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const INSTANCE: string = `fabrikam/${REPOSITORY}/752`;
const URL: string = "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/752";
const CREATED: number = Date.UTC(2026, 10, 20, 12);
const COMMIT: string = "0123456789abcdef0123456789abcdef01234567";
const OLD: number = Date.UTC(2026, 0, 5, 12);
const MISSING: string = "key This pull request can't be shown. Sign in to its organization in Settings → Accounts and hosts, or check that it still exists.";
const reference: HostReference = new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 752);
const item: HostItem = new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Open, "Export notes as Markdown from the shared notes list", URL,
  new HostPerson("monalisa@fabrikam.test", null, null), CREATED, null, 0,
  HostChanges.uncounted("users/monalisa/7521-export-notes", "main", "0123456789abcdef0123456789abcdef01234567"));
const story: HostWorkItemType = new HostWorkItemType("User Story", "009CCC", "icon_book");
const pullRequest: HostPullRequest = new HostPullRequest(item, [
  new HostReviewer(new HostPerson("octocat@fabrikam.test", null, null), 0.5, "Approved with suggestions", true),
  new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), -0.5, "Waiting for the author", false),
  new HostReviewer(new HostPerson("[Web Site]\\Web Team", null, null), 0, "No vote", false),
  new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), -1, "Rejected", false)
], [
  new HostPolicy("Minimum number of reviewers", PolicyState.Approved, true, null),
  new HostPolicy("Comment requirements", PolicyState.Rejected, true, null),
  new HostPolicy("Work item linking", PolicyState.Running, false, null)
], [
  new HostBuild("site-ci", CheckState.Succeeded, "https://dev.azure.com/fabrikam/web/_build/results?buildId=7", CREATED, CREATED + 372_000),
  new HostBuild("dependency scan", CheckState.Queued, null, null, null)
], true, "Readers see **due dates** before they pass.", 5, [
  new HostWorkItemLink(7521, "Export notes as Markdown files", story, "Active", WorkItemCategory.InProgress, "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/7521"),
  new HostWorkItemLink(7499, "Due dates ignore local times", new HostWorkItemType("Bug", "CC293D", "icon_unknown"), "New",
    WorkItemCategory.Proposed, "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/7499")
]);

const opened: HostPullRequest = new HostPullRequest(item, [], [], [], false, "", 5, []);
const merged: HostPullRequest = new HostPullRequest(new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Merged, item.title, URL, null, CREATED, CREATED, 0,
  item.changes), [], [], [], false, "", 5, []);

function cloneStatus(branch: string = "main", upstream: string = "origin/main"): JsonValue {
  return new GitStatus(branch, "a".repeat(40), new StatusUpstream(upstream, 0, 1, false), [], false, `f-${branch}`, null,
    new GitRemote("origin", "dev.azure.com", "fabrikam/Web%20Site/_git/site", RemoteTransport.Https)).toJson();
}

function otherPullRequest(state: ReferenceState): HostPullRequest {
  const other = new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 7);
  return new HostPullRequest(new HostItem(other, ReferenceKind.PullRequest, state, "Another change", URL, null, CREATED,
    state === ReferenceState.Merged ? CREATED : null, 0,
    HostChanges.uncounted("another-change", "main", "0123456789abcdef0123456789abcdef01234567")), [], [], [], false, "", null, []);
}

function wordsOf(node: Node): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); !Object.isNull(text); text = walker.nextNode())
    words.push((text.textContent ?? "").trim());
  return words.filter(t => t.length > 0).join(" ").replace(/\s+/g, " ");
}

class SideBySideRenderer extends TestComponentRenderer {
  public override insertRootElement(rootElementId: string): void {
    const root: HTMLDivElement = document.createElement("div");
    root.id = rootElementId;
    document.body.append(root);
  }

  public override removeAllRootElements(): void {
    for (const root of document.querySelectorAll("[id^=root]"))
      root.remove();
  }
}

class Page {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context).ignore(AzureDevOpsNames.readPersonAvatarMethod);
  public fixture: ComponentFixture<AzureDevOpsPullRequestComponent> | null = null;
  public view: ComponentFixture<AzureDevOpsPullRequestDetailComponent> | null = null;
  public readonly active: WritableSignal<boolean> = signal(true);

  public constructor(threads: readonly HostThread[] = [], signIn: HostSignIn | Error = HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", "Mona Lisa", null, []))) {
    const answer: JsonValue = new HostPullRequestThreads(threads, false).toJson();
    const types: JsonValue = ["noFastForward", "squash", "rebase", "rebaseMerge"];
    void ActionNotices.answerAsync(this.context);
    this.requests.answer(AzureDevOpsNames.readPullRequestThreadsMethod, answer, answer, answer);
    if (signIn instanceof Error)
      this.requests.fail(AzureDevOpsNames.readSignInMethod, signIn);
    else
      this.requests.answer(AzureDevOpsNames.readSignInMethod, signIn.toJson());
    this.requests.answer(AzureDevOpsNames.readMergeTypesMethod, types, types, types);
    this.requests.otherwise(AzureDevOpsNames.readPullRequestChangesMethod, new HostPullRequestFiles(null, null, [], false).toJson())
      .otherwise(AzureDevOpsNames.readPullRequestUpdatesMethod, new HostPullRequestUpdates([], false).toJson());
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public payloadsOf(method: string): readonly unknown[] {
    return this.requests.payloads.filter((_, i) => this.requests.methods[i] === method);
  }

  public get element(): HTMLElement {
    const element = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get detail(): HTMLElement {
    const element = this.view?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The view isn't open.");
    return element;
  }

  public get text(): string {
    return wordsOf(this.element);
  }

  public get links(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => t[0]);
  }

  public async openAsync(instance: string = INSTANCE): Promise<this> {
    this.create(instance);
    await this.settleAsync();
    return this;
  }

  public create(instance: string = INSTANCE): void {
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context },
      { provide: WindowPartTokens.activeDocument, useValue: this.active }, { provide: TestComponentRenderer, useClass: SideBySideRenderer }, provideMarkdown()] });
    onTestFinished(PullRequestSelection.of(this.context).listen());
    this.fixture = TestBed.createComponent(AzureDevOpsPullRequestComponent);
    this.fixture.componentRef.setInput("instance", instance);
    this.fixture.autoDetectChanges();
    this.remakeView();
  }

  public remakeView(): void {
    this.view?.destroy();
    this.view = TestBed.createComponent(AzureDevOpsPullRequestDetailComponent);
    this.view.componentRef.setInput("instance", "selected");
    this.view.autoDetectChanges();
  }

  public untilAsync(done: () => boolean): Promise<void> {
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

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    this.view?.detectChanges();
    await this.fixture?.whenStable();
    await this.view?.whenStable();
  }

  public query(selector: string): Element | null {
    return this.element.querySelector(selector) ?? this.detail.querySelector(selector);
  }

  public files(): string[] {
    return this.queryAll("nol-git-pull-request-files .row:not(.folder)").map(t => `${t.querySelector(".letter")?.textContent ?? ""} ${t.getAttribute("title") ?? ""}`);
  }

  public queryAll<T extends Element = Element>(selector: string): T[] {
    return [...this.element.querySelectorAll<T>(selector), ...this.detail.querySelectorAll<T>(selector)];
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector), ...this.detail.querySelectorAll(selector)].map(wordsOf);
  }

  public find(selector: string): HTMLElement {
    const found = this.element.querySelector(selector) ?? this.detail.querySelector(selector);
    if (!(found instanceof HTMLElement))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public async voteAsync(choice: string): Promise<string[]> {
    const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")];
    this.find(".vote-menu").click();
    await this.untilAsync(() => items().length > 0);
    const listed: string[] = items().map(wordsOf);
    const chosen = items().find(t => wordsOf(t) === choice);
    if (Object.isUndefined(chosen))
      throw new Error(`The vote menu has no ${choice}.`);
    chosen.click();
    return listed;
  }

  public async untilAskedAsync(method: string, count: number): Promise<void> {
    while (this.payloadsOf(method).length < count)
      await this.requests.askedAsync(this.requests.answered.length + 1);
  }

  public async completeWithPullAsync(folder: string = "/work/site"): Promise<void> {
    onTestFinished(GitFolder.provide(new FakeWindowPartContext(), signal(folder)));
    await this.openAsync();
    await this.untilAsync(() => !Object.isNull(this.query(".pull-after")) && !Object.isNull(this.query(".complete-merge:not([disabled])")));
    this.find(".pull-after input").click();
    await this.settleAsync();
    await this.clickAsync("Complete merge");
    this.find(".confirm-action").click();
  }

  public async clickAsync(label: string): Promise<void> {
    const found = [...this.element.querySelectorAll("button"), ...this.detail.querySelectorAll("button")]
      .find(t => wordsOf(t).includes(label) || t.getAttribute("aria-label") === label);
    if (Object.isUndefined(found))
      throw new Error(`No button reads ${label}.`);
    found.click();
    await this.settleAsync();
  }
}

describe("AzureDevOpsPullRequestComponent", () => {
  it("reads the pull request its document names and shows its header, description, policies, reviewers, work items with their state's colour and builds", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();

    const opened: string = DatePattern.format(new Date(CREATED), "MMM d");
    expect([page.requests.methods.slice(0, 2), [...page.requests.methods.slice(2)].sort(), page.payloadsOf(AzureDevOpsNames.readSignInMethod),
      page.payloadsOf(AzureDevOpsNames.readPullRequestMethod), page.payloadsOf(AzureDevOpsNames.readMergeTypesMethod)]).toEqual([
      [AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readPullRequestMethod],
      [AzureDevOpsNames.readMergeTypesMethod, AzureDevOpsNames.readPullRequestChangesMethod, AzureDevOpsNames.readPullRequestThreadsMethod,
        AzureDevOpsNames.readPullRequestUpdatesMethod, AzureDevOpsNames.readSignInMethod].sort(), [null, null], [reference.toJson()], [reference.toJson()]]);
    expect(page.texts(".title-line")).toEqual(["radio_button_checked Active !752 Export notes as Markdown from the shared notes list open_in_new Open in Azure DevOps"]);
    expect(page.texts(".vote-line")).toEqual(["Your vote: Rejected. Votes and comments go to Azure DevOps as you. check Approve keyboard_arrow_down"]);
    expect(page.texts(".meta")).toEqual([`M monalisa@fabrikam.test wants to merge users/monalisa/7521-export-notes into main · 5 commits · opened ${opened}`
      + " schedule Completes by itself once its policies pass"]);
    expect(page.texts(".tab")).toEqual(["Overview", "Files 0", "Updates 0", "Commits 5", "Conflicts"]);
    await page.untilAsync(() => !Object.isNull(page.query(".description strong")));
    expect(page.find(".description strong").textContent).toBe("due dates");
    expect(page.texts(".card-head [role=heading], .card-head [nolSectionHeaderDetail]")).toEqual(["Policies", "1 of 2 required passed · branch main"]);
    expect(page.texts(".policy")).toEqual(["check_circle Minimum number of reviewers Required", "error Comment requirements Required",
      "progress_activity Work item linking Optional · running"]);
    expect([...page.queryAll(".policy [role=img]")].map(t => t.getAttribute("aria-label"))).toEqual(["Passed", "Failed", "Running"]);
    expect(page.texts(".reviewer")).toEqual(["O check octocat@fabrikam.test Approved with suggestions Required",
      "H schedule hubot@fabrikam.test Waiting for the author", "groups Web Team No vote yet · optional", "M close monalisa@fabrikam.test Rejected"]);
    expect([page.queryAll(".vote.approved").length, page.queryAll(".vote.waiting").length,
      page.queryAll(".vote.rejected").length]).toEqual([1, 1, 1]);
    expect(page.texts("button.row")).toEqual(["menu_book 7521 Export notes as Markdown files Active", "description 7499 Due dates ignore local times New"]);
    expect([...page.queryAll<HTMLElement>(".work-state .dot")].map(t => t.style.backgroundColor)).toEqual(["var(--nol-accent)", "var(--nol-text-muted)"]);
    expect(page.texts("div.row")).toEqual(["check_circle site-ci · 6 min 12 s open_in_new", "radio_button_unchecked dependency scan"]);
  });

  it("keeps the overview to one column and shows the reviewers, policies, builds, work items and Complete in the Pull request view, in that order", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.detail.querySelector("nol-git-azure-devops-complete")));

    expect([page.element.querySelector(".side, .reviewer, .policy, div.row, button.row, nol-git-azure-devops-complete"),
      [...page.detail.querySelectorAll(".detail > section, nol-git-azure-devops-complete")].map(t => t.getAttribute("aria-label") ?? t.tagName.toLowerCase())])
      .toEqual([null, ["Reviewers", "Policies", "Builds", "Work items", "nol-git-azure-devops-complete"]]);
  });

  it("brings the Pull request view to the front, without the focus, once each pull request the document names is read, and titles it for the one it shows",
    async () => {
      const page = new Page();
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), otherPullRequest(ReferenceState.Open).toJson());
      await page.openAsync();
      const first: unknown = page.context.callsOf("updateView").at(-1);
      page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
      await page.untilAsync(() => page.texts(".title-line").some(t => t.includes("Another change")));
      await page.settleAsync();

      expect([page.context.callsOf("openView"), page.context.callsOf("showView"), first, page.context.callsOf("updateView").at(-1)])
        .toEqual([[["git-azure-devops.pullRequestDetail", "selected", "Pull request !752"], ["git-azure-devops.pullRequestDetail", "selected", "Pull request !7"]], [],
          ["git-azure-devops.pullRequestDetail", "selected", { title: "Pull request !752" }], ["git-azure-devops.pullRequestDetail", "selected", { title: "Pull request !7" }]]);
    });

  it("opens no view for a document read while another is in front, and brings it forward once the person brings the document to the front, once", async () => {
    const page = new Page();
    page.active.set(false);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    const behind: number = page.context.callsOf("openView").length;
    page.active.set(true);
    await page.settleAsync();
    const front: number = page.context.callsOf("openView").length;
    page.active.set(true);
    await page.settleAsync();

    expect([behind, front, page.context.callsOf("openView").length, page.context.callsOf("showView")]).toEqual([0, 1, 1, []]);
  });

  it("tells the Git panel its pull request's page is in front while its document is active, until the page closes", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    const front: boolean = PullRequestPages.isActive(INSTANCE);
    page.active.set(false);
    const behind: boolean = PullRequestPages.isActive(INSTANCE);
    page.active.set(true);
    page.fixture?.destroy();

    expect([front, behind, PullRequestPages.isActive(INSTANCE)]).toEqual([true, false, false]);
  });

  it("keeps the last pull request in the view while another kind of document is in front, and says to open one once no pull request is open", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    page.active.set(false);
    await page.settleAsync();
    const kept: string[] = page.texts(".reviewer");
    page.fixture?.destroy();
    page.view?.detectChanges();
    await page.view?.whenStable();

    expect([kept.length, wordsOf(page.detail), page.context.callsOf("updateView").at(-1)]).toEqual([4, "Open a pull request to see its details here.",
      ["git-azure-devops.pullRequestDetail", "selected", { title: "Pull request" }]]);
  });

  it("clears the pull request, its description, comments and the view's reviewers once the person signs out, says so with Sign in, and reads it anew once they sign in",
    async () => {
      const page = new Page([new HostThread(3, ThreadStatus.Active, null, null,
        [new HostComment(1, null, new HostPerson("octocat@fabrikam.test", null, null), CREATED, "See the spec.")])]);
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), pullRequest.toJson());
      page.context.answer("runCommandAsync", async () => null);
      await page.openAsync();
      await page.untilAsync(() => !Object.isNull(page.query(".comment")) && !Object.isNull(page.query(".description strong")));
      const before: number[] = [page.queryAll(".comment").length, page.queryAll(".reviewer").length];

      page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
      await page.untilAsync(() => !Object.isNull(page.query(".signed-out")) && page.queryAll(".reviewer").length === 0);
      const signedOut: unknown[] = [page.text, wordsOf(page.detail), page.queryAll(".comment, .description, .reviewer").length];
      page.find(".signed-out button").click();
      await page.settleAsync();
      page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", "Mona Lisa", null, [])).toJson());
      await page.untilAsync(() => !Object.isNull(page.query(".comment")) && !Object.isNull(page.query(".description strong")) && page.queryAll(".reviewer").length > 0);

      expect([before, signedOut, page.context.callsOf("runCommandAsync"), page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length,
        page.payloadsOf(AzureDevOpsNames.readPullRequestThreadsMethod).length]).toEqual([[1, 4],
        ["key You signed out of Azure DevOps, so this pull request isn't shown. Sign in to read it again. Sign in", "Open a pull request to see its details here.", 0],
        [["desktop.openSettings", { page: "git.accounts" }]], 2, 2]);
    });

  it("hides the pull request the view kept while another kind of document is in front once the person signs out, and after they sign in until the document is in front",
    async () => {
      const page = new Page();
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), pullRequest.toJson());
      await page.openAsync();
      page.active.set(false);
      await page.settleAsync();
      const kept: number = page.queryAll(".reviewer").length;

      page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
      await page.untilAsync(() => page.queryAll(".reviewer").length === 0);
      const signedOut: string = wordsOf(page.detail);
      page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", "Mona Lisa", null, [])).toJson());
      await page.untilAsync(() => !Object.isNull(page.element.querySelector("article")));
      await page.settleAsync();
      const signedIn: number = page.queryAll(".reviewer").length;
      page.active.set(true);
      await page.untilAsync(() => page.queryAll(".reviewer").length > 0);

      expect([kept, signedOut, signedIn, page.queryAll(".reviewer").length]).toEqual([4, "Open a pull request to see its details here.", 0, 4]);
    });

  it.each([["squash", "schedule Auto-complete set: squash commit when policies pass"], ["rebaseMerge", "schedule Auto-complete set: semi-linear merge when policies pass"],
    ["fastForwardOnly", "schedule Completes by itself once its policies pass"], [null, "schedule Completes by itself once its policies pass"]])(
    "names the merge type %s auto-complete completes with, and says only that it completes by itself without one it knows", async (mergeType, line) => {
      const page = new Page();
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(pullRequest.item, pullRequest.reviewers, pullRequest.policies, pullRequest.builds,
        true, pullRequest.description, pullRequest.commitCount, pullRequest.workItems, mergeType).toJson());
      await page.openAsync();

      expect(page.texts(".auto")).toEqual([line]);
    });

  it("shows a build policy's build number beside its name, running after Required or Optional for a policy that runs, and each build's number", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [
      new HostPolicy("Build: garden-web PR validation", PolicyState.Approved, true, null, "20261121.4"),
      new HostPolicy("Build: dependency scan", PolicyState.Running, false, null, "20261121.5"),
      new HostPolicy("Build: smoke", PolicyState.Running, true, null)
    ], [
      new HostBuild("PR validation", CheckState.Succeeded, null, CREATED, CREATED + 372_000, "20261121.4"),
      new HostBuild("dependency scan", CheckState.Queued, null, null, null)
    ], false, "", 1, []).toJson());
    await page.openAsync();

    expect(page.texts(".policy")).toEqual(["check_circle Build: garden-web PR validation 20261121.4 Required", "progress_activity Build: dependency scan 20261121.5 Optional · running",
      "progress_activity Build: smoke Required · running"]);
    expect(page.texts("div.row")).toEqual(["check_circle PR validation · 6 min 12 s #20261121.4", "radio_button_unchecked dependency scan"]);
  });

  it("opens the pull request, a work item and a build on Azure DevOps", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync();

    for (const label of ["Open in Azure DevOps", "Export notes as Markdown files"])
      await page.clickAsync(label);
    page.find("div.row button").click();
    await page.settleAsync();

    expect(page.links).toEqual([URL, "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/7521",
      "https://dev.azure.com/fabrikam/web/_build/results?buildId=7"]);
  });

  it("switches to Updates and Commits inside the page, Updates showing the pushes the page read and Commits reading when it first opens, each keeping its answer and"
    + " count while another tab shows", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestUpdatesMethod, new HostPullRequestUpdates([new HostPullRequestUpdate(1, null, OLD, COMMIT, null)], false).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestCommitsMethod, new HostPullRequestCommits([new HostPullRequestCommit(COMMIT, "Add note export", "Mona Lisa", OLD),
      new HostPullRequestCommit(COMMIT, "Respect local times", "Mona Lisa", OLD)], false).toJson());
    await page.openAsync();
    const current = (): (string | null)[] => [...page.queryAll(".tab")].map(t => t.getAttribute("aria-current"));
    const shown = (): boolean[] => [".body", "nol-git-azure-devops-pull-request-updates", "nol-git-pull-request-commits"]
      .map(t => page.query(t)?.checkVisibility() ?? false);

    const before = [current(), shown(), page.texts(".tab")];
    await page.clickAsync("Updates");
    await page.untilAsync(() => page.texts(".tab")[2] === "Updates 1");
    const updates = [current(), shown(), page.texts("nol-git-azure-devops-pull-request-updates .row")];
    await page.clickAsync("Commits");
    await page.untilAsync(() => page.texts(".tab")[3] === "Commits 2");
    const commits = [current(), shown(), page.texts("nol-git-pull-request-commits .subject")];
    await page.clickAsync("Overview");
    await page.clickAsync("Updates");

    expect(before).toEqual([["page", null, null, null, null], [true, false, false], ["Overview", "Files 0", "Updates 1", "Commits 5", "Conflicts"]]);
    expect(updates).toEqual([[null, null, "page", null, null], [false, true, false], [`Update 1 Someone ${DatePattern.format(new Date(OLD), "MMM d")} 0123456`]]);
    expect(commits).toEqual([[null, null, null, "page", null], [false, false, true], ["Add note export", "Respect local times"]]);
    const tabReads: unknown[] = page.requests.methods.filter(t => t !== AzureDevOpsNames.readSignInMethod && t !== AzureDevOpsNames.readMergeTypesMethod);
    expect([current(), shown(), tabReads]).toEqual([[null, null, "page", null, null], [false, true, false], [AzureDevOpsNames.readPullRequestMethod,
      AzureDevOpsNames.readPullRequestChangesMethod, AzureDevOpsNames.readPullRequestUpdatesMethod, AzureDevOpsNames.readPullRequestThreadsMethod,
      AzureDevOpsNames.readPullRequestCommitsMethod]]);
  });

  it("counts Files and Updates before they open, from one read of each once the pull request shows, which the tabs show without reading again", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestChangesMethod, new HostPullRequestFiles(COMMIT, null, Array.from({ length: 12 }, (_, i) =>
      new HostPullRequestFile(`src/f${String(i)}.ts`, FileChangeKind.Modified, null)), false).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestUpdatesMethod, new HostPullRequestUpdates(Array.from({ length: 100 }, (_, i) =>
      new HostPullRequestUpdate(i + 1, null, OLD, COMMIT, null)), true).toJson());
    await page.openAsync();
    const counted = page.texts(".tab");

    await page.clickAsync("Files");
    await page.clickAsync("Updates");

    expect(counted).toEqual(["Overview", "Files 12", "Updates 100+", "Commits 5", "Conflicts"]);
    expect([page.files().length, page.texts("nol-git-azure-devops-pull-request-updates .row").length,
      page.payloadsOf(AzureDevOpsNames.readPullRequestChangesMethod), page.payloadsOf(AzureDevOpsNames.readPullRequestUpdatesMethod)])
      .toEqual([12, 100, [reference.toJson()], [reference.toJson()]]);
  });

  it("says a tab is reading while the page's read of it runs, then shows its answer", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    const files = page.requests.hold(AzureDevOpsNames.readPullRequestChangesMethod);
    const updates = page.requests.hold(AzureDevOpsNames.readPullRequestUpdatesMethod);
    page.create();
    await page.untilAsync(() => !Object.isNull(page.query(".tab")));
    const status = (): string[] => page.texts(".pane:not([hidden]) [role=status]");
    page.queryAll<HTMLElement>(".tab")[1]?.click();
    await page.untilAsync(() => status().length > 0);
    const reading = [status(), page.texts(".tab")[1]];
    page.queryAll<HTMLElement>(".tab")[2]?.click();
    await page.untilAsync(() => status()[0] !== reading[0]?.[0]);
    const updating = status();

    files(new HostPullRequestFiles(COMMIT, null, [new HostPullRequestFile("src/a.ts", FileChangeKind.Added, null)], false).toJson());
    updates(new HostPullRequestUpdates([new HostPullRequestUpdate(1, null, OLD, COMMIT, null)], false).toJson());
    await page.untilAsync(() => page.texts(".tab")[2] === "Updates 1");
    await page.settleAsync();

    expect([reading, updating]).toEqual([[["Reading the files on Azure DevOps."], "Files"], ["Reading the updates on Azure DevOps."]]);
    expect([page.texts(".tab")[1], page.texts("nol-git-azure-devops-pull-request-updates .row").length, page.query(".pane > .notice")]).toEqual(["Files 1", 1, null]);
  });

  it("logs a read of a tab the window fails, shows no count for it, and reads it when the tab opens", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.fail(AzureDevOpsNames.readPullRequestChangesMethod, new WindowFailure("The runtime stopped."));
    page.requests.fail(AzureDevOpsNames.readPullRequestUpdatesMethod, new WindowFailure("The runtime stopped."));
    page.requests.answer(AzureDevOpsNames.readPullRequestChangesMethod, new HostPullRequestFiles(COMMIT, null, [new HostPullRequestFile("src/a.ts",
      FileChangeKind.Added, null)], false).toJson());
    await page.openAsync();
    const failed = [page.texts(".tab"), page.logs];

    await page.clickAsync("Files");
    await page.untilAsync(() => page.texts(".tab")[1] === "Files 1");

    expect(failed).toEqual([["Overview", "Files", "Updates", "Commits 5", "Conflicts"], [
      "The Azure DevOps module's git-azure-devops.readPullRequestChanges request failed: WindowFailure: The runtime stopped.",
      "The Azure DevOps module's git-azure-devops.readPullRequestUpdates request failed: WindowFailure: The runtime stopped."]]);
    expect([page.files(), page.payloadsOf(AzureDevOpsNames.readPullRequestChangesMethod).length]).toEqual([["A src/a.ts"], 2]);
  });

  it("drops a tab's answer or failure read for a pull request the page left", async () => {
    const page = new Page();
    const other = new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 7);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), otherPullRequest(ReferenceState.Open).toJson());
    const files = page.requests.hold(AzureDevOpsNames.readPullRequestChangesMethod);
    const updates = page.requests.holdFailure(AzureDevOpsNames.readPullRequestUpdatesMethod);
    page.create();
    await page.untilAskedAsync(AzureDevOpsNames.readPullRequestUpdatesMethod, 1);

    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => page.texts(".title")[0] === "Another change");
    files(new HostPullRequestFiles(COMMIT, null, [new HostPullRequestFile("src/a.ts", FileChangeKind.Added, null)], false).toJson());
    updates(new WindowFailure("The runtime stopped."));
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.texts(".tab"), page.payloadsOf(AzureDevOpsNames.readPullRequestChangesMethod), page.logs.length])
      .toEqual([["Overview", "Files 0", "Updates 0", "Commits", "Conflicts"], [reference.toJson(), other.toJson()], 1]);
  });

  it("rethrows a failure of a tab's read that isn't the window's", async () => {
    const page = new Page();
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.fail(AzureDevOpsNames.readPullRequestChangesMethod, new RangeError("Unexpected."));
    await page.openAsync();

    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("goes back to Overview with no tab read for another document instance", async () => {
    const page = new Page();
    const other = new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 7);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), new HostPullRequest(new HostItem(other, ReferenceKind.PullRequest,
      ReferenceState.Open, "Another change", URL, null, CREATED, null, 0, HostChanges.uncounted("another-change", "main", COMMIT)), [], [], [], false, "", null,
      []).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestCommitsMethod, new HostPullRequestCommits([], false).toJson());
    await page.openAsync();
    await page.clickAsync("Commits");
    await page.untilAsync(() => page.texts(".tab")[3] === "Commits 0");

    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => page.texts(".title")[0] === "Another change");

    expect([page.texts(".tab"), page.query("nol-git-pull-request-commits"), page.find(".tab").getAttribute("aria-current")])
      .toEqual([["Overview", "Files 0", "Updates 0", "Commits", "Conflicts"], null, "page"]);
  });

  it("switches to Files and Conflicts inside the page, Files showing the files the page read and Conflicts reading when it first opens, with their counts",
    async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestChangesMethod, new HostPullRequestFiles(COMMIT, null, [new HostPullRequestFile("src/a.ts",
      FileChangeKind.Added, null), new HostPullRequestFile("src/b.ts", FileChangeKind.Modified, null)], false).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestConflictsMethod, new HostPullRequestConflicts(["src/b.ts"], false).toJson());
    await page.openAsync();
    const current = (): (string | null)[] => [...page.queryAll(".tab")].map(t => t.getAttribute("aria-current"));
    const shown = (): boolean[] => [".body", "nol-git-pull-request-files", "nol-git-pull-request-conflicts"]
      .map(t => page.query(t)?.checkVisibility() ?? false);

    await page.clickAsync("Files");
    await page.untilAsync(() => page.texts(".tab")[1] === "Files 2");
    const files = [current(), shown(), page.files()];
    await page.clickAsync("Conflicts");
    await page.untilAsync(() => page.texts(".tab")[4] === "Conflicts 1");

    expect(files).toEqual([[null, "page", null, null, null], [false, true, false], ["A src/a.ts", "M src/b.ts"]]);
    const tabReads: unknown[] = page.requests.methods.filter(t => t !== AzureDevOpsNames.readSignInMethod && t !== AzureDevOpsNames.readMergeTypesMethod);
    expect([current(), shown(), page.texts("nol-git-pull-request-conflicts .row"), tabReads]).toEqual([[null, null, null, null, "page"],
      [false, false, true], ["warning src/b.ts"], [AzureDevOpsNames.readPullRequestMethod, AzureDevOpsNames.readPullRequestChangesMethod,
        AzureDevOpsNames.readPullRequestUpdatesMethod, AzureDevOpsNames.readPullRequestThreadsMethod, AzureDevOpsNames.readPullRequestConflictsMethod]]);
  });

  it("shows a pull request with nothing to list, no commit count and no author plainly", async () => {
    const page = new Page();
    const bare = new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Draft, "Draft: new intake form", URL, null, CREATED, null, 0,
      HostChanges.uncounted("intake-form", "main", "0123456789abcdef0123456789abcdef01234567"));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(bare, [], [new HostPolicy("Build", PolicyState.Queued, true, null)], [], false, " ",
      null, []).toJson());
    await page.openAsync();

    expect(page.texts(".meta")[0]?.startsWith("Someone wants to merge intake-form into main · opened")).toBe(true);
    expect(page.texts(".tab")).toEqual(["Overview", "Files 0", "Updates 0", "Commits", "Conflicts"]);
    expect([page.texts(".card-head [role=heading], .card-head [nolSectionHeaderDetail]"), page.texts(".description p"), page.texts(".list p")]).toEqual([["Policies",
      "0 of 1 required passed · branch main"], ["No description."],
      ["No reviewers.", "No builds.", "No linked work items."]]);
    expect(page.texts(".policy")).toEqual(["schedule Build Required"]);
  });

  it("times a running build from its start to when the page read it", async () => {
    const page = new Page();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(CREATED + 600_000);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const running = new HostPullRequest(item, [], [], [new HostBuild("site-ci", CheckState.Running, null, CREATED + 600_000 - 125_000, null)], false, "", 1, []);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, running.toJson());
    await page.openAsync();

    expect(page.texts("div.row")[0]).toBe("progress_activity site-ci · 2 min 5 s so far");
    expect(page.texts(".card p")).toEqual(["No branch policies."]);
    expect(page.texts(".meta")[0]).toContain("· 1 commit ·");
  });

  it("says so, without asking Azure DevOps, for a document that names no pull request", async () => {
    const page = await new Page().openAsync("fabrikam/752");

    expect([page.text, page.requests.methods]).toEqual([MISSING, [AzureDevOpsNames.readSignInMethod]]);
  });

  it("says so when Azure DevOps shows no pull request", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, null);
    await page.openAsync();

    expect(page.text).toBe(MISSING);
  });

  it("says it is reading until the answer comes", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
    page.create();
    await page.requests.askedAsync(1);
    await page.untilAsync(() => page.text === "Reading the pull request on Azure DevOps.");
    const reading: string = page.text;

    release(pullRequest.toJson());
    await page.settleAsync();

    expect([reading, page.query("[role=status]")]).toEqual(["Reading the pull request on Azure DevOps.", null]);
    expect(page.texts(".title")).toEqual(["Export notes as Markdown from the shared notes list"]);
  });

  it("drops the pull request a read brings back after the person signed out while it was on its way", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
    page.create();
    await page.requests.askedAsync(1);

    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
    await page.untilAsync(() => !Object.isNull(page.query(".signed-out")));
    release(pullRequest.toJson());
    await page.settleAsync();

    expect([page.texts(".title"), page.queryAll(".signed-out, .reviewer").length, page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length]).toEqual([[], 1, 1]);
  });

  it("shows a view made after the person signed out none of the pull request an earlier view kept", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    page.active.set(false);
    await page.settleAsync();
    const kept: number = page.queryAll(".reviewer").length;

    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
    await page.settleAsync();
    page.remakeView();
    await page.settleAsync();

    expect([kept, page.queryAll(".reviewer").length, wordsOf(page.detail)]).toEqual([4, 0, "Open a pull request to see its details here."]);
  });

  it("logs a request the window fails, offers to try again, and shows the pull request the retry reads", async () => {
    const page = new Page();
    page.requests.fail(AzureDevOpsNames.readPullRequestMethod, new WindowFailure("The runtime stopped."));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    const failed: string = page.text;

    await page.clickAsync("Try again");

    expect(failed).toBe("error Azure DevOps didn't answer. Try again to read this pull request. Try again");
    expect(page.context.callsOf("log").map(t => t[0])).toEqual([
      "The Azure DevOps module's git-azure-devops.readPullRequest request failed: WindowFailure: The runtime stopped."]);
    expect(page.texts(".title")).toEqual(["Export notes as Markdown from the shared notes list"]);
  });

  it("rethrows a failure that isn't the window's while it reads", async () => {
    const page = new Page();
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    page.requests.fail(AzureDevOpsNames.readPullRequestMethod, new RangeError("Unexpected."));
    await page.openAsync();

    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("logs a link the window can't open, and rethrows a failure that isn't the window's", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    let calls = 0;
    page.context.answer("openLinkAsync", async () => {
      calls++;
      throw calls === 1 ? new WindowFailure("No browser.") : new RangeError("Unexpected.");
    });
    await page.openAsync();

    await page.clickAsync("Open in Azure DevOps");
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    await page.clickAsync("Open in Azure DevOps");

    expect(page.context.callsOf("log").map(t => t[0])).toEqual([`The Azure DevOps module couldn't open ${URL}: WindowFailure: No browser.`]);
    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("logs a link in the Pull request view that the window can't open, and rethrows a failure that isn't the window's", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    let calls = 0;
    page.context.answer("openLinkAsync", async () => {
      calls++;
      throw calls === 1 ? new WindowFailure("No browser.") : new RangeError("Unexpected.");
    });
    await page.openAsync();

    await page.clickAsync("Export notes as Markdown files");
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    await page.clickAsync("Export notes as Markdown files");

    expect(page.context.callsOf("log").map(t => t[0]))
      .toEqual(["The Azure DevOps module couldn't open https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/7521: WindowFailure: No browser."]);
    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("reads again for another document instance, and drops an answer for the one it left", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
    const other = new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 7);
    const otherItem = new HostItem(other, ReferenceKind.PullRequest, ReferenceState.Open, "Another change", URL, null, CREATED, null, 0,
      HostChanges.uncounted("another-change", "main", "0123456789abcdef0123456789abcdef01234567"));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(otherItem, [], [], [], false, "", null, []).toJson());
    page.create();
    await page.requests.askedAsync(1);

    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => page.texts(".title")[0] === "Another change");
    release(pullRequest.toJson());
    await page.settleAsync();

    expect([page.payloadsOf(AzureDevOpsNames.readPullRequestMethod), page.payloadsOf(AzureDevOpsNames.readMergeTypesMethod)]).toEqual([
      [reference.toJson(), other.toJson()], [other.toJson()]]);
    expect(page.texts(".title")).toEqual(["Another change"]);
  });

  it("drops a failure for a document instance it left", async () => {
    const page = new Page();
    const fail = page.requests.holdFailure(AzureDevOpsNames.readPullRequestMethod);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.create(`fabrikam/${REPOSITORY}/7`);
    await page.requests.askedAsync(1);

    page.fixture?.componentRef.setInput("instance", INSTANCE);
    await page.untilAsync(() => page.texts(".title")[0] === "Export notes as Markdown from the shared notes list");
    fail(new WindowFailure("The runtime stopped."));
    await page.settleAsync();

    expect([page.query("[role=alert]"), page.texts(".title")]).toEqual([null, ["Export notes as Markdown from the shared notes list"]]);
  });

  it("shows the opened date by the date and time format setting, and again when it changes", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    const before: string = page.texts(".meta")[0] ?? "";
    onTestFinished(() => TimeFormatsFixture.reset());
    TimeFormatsFixture.use24Hour();
    const after: string = DatePattern.format(new Date(CREATED), "d MMM");
    await page.untilAsync(() => (page.texts(".meta")[0] ?? "").includes(`opened ${after}`));

    expect([before.includes(`opened ${DatePattern.format(new Date(CREATED), "MMM d")}`), page.texts(".meta")[0]?.includes(`opened ${after}`)]).toEqual([true, true]);
  });

  it("opens a link in the description through the window, with the gesture that opened it", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [], [], false, "See [the spec](https://example.com/spec).", 5, [])
      .toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".description a")));

    page.find(".description a").click();
    await page.settleAsync();

    expect(page.context.callsOf("openLinkAsync")).toEqual([["https://example.com/spec", { gesture: expect.anything() }]]);
  });

  it("shows the pull request's comments after its policies, and opens a link in a comment through the window", async () => {
    const page = new Page([new HostThread(3, ThreadStatus.Active, null, null,
      [new HostComment(1, null, new HostPerson("octocat@fabrikam.test", null, null), CREATED, "See [the spec](https://example.com/spec).")])]);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".comment a")));

    const sections = [...page.element.querySelectorAll(".column > *")].map(t => t.getAttribute("aria-label") ?? t.tagName.toLowerCase());
    page.find(".comment a").click();
    await page.settleAsync();

    expect(sections).toEqual(["Description", "nol-git-pull-request-threads"]);
    expect(page.context.callsOf("openLinkAsync")).toEqual([["https://example.com/spec", { gesture: expect.anything() }]]);
  });

  it("shows the Azure DevOps references in the description and comments as chips, opens a work item or pull request in the app, and others through the window",
    async () => {
      const page = new Page([new HostThread(3, ThreadStatus.Active, null, null,
        [new HostComment(1, null, new HostPerson("octocat@fabrikam.test", null, null), CREATED, "Also #7499.")])]);
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [], [], false,
        `Fixes AB#7521, follows [!12](https://dev.azure.com/fabrikam/Web%20Site/_git/${REPOSITORY}/pullrequest/12) and https://dev.azure.com/contoso/_workitems/edit/3.`,
        5, []).toJson());
      page.context.answer("openLinkAsync", async () => undefined);
      await page.openAsync();
      await page.untilAsync(() => !Object.isNull(page.query(".comment a.nol-markdown-link")));
      const links: HTMLAnchorElement[] = [...page.queryAll<HTMLAnchorElement>(".description a.nol-markdown-link, .comment a.nol-markdown-link")];

      for (const link of links)
        link.click();
      await page.settleAsync();

      expect(links.map(t => [t.matches("[nol-link-reference-chip]"), wordsOf(t)]))
        .toEqual([[true, "Work item 7521"], [true, "!12"], [true, "Work item 3"], [true, "Work item 7499"]]);
      expect(page.context.callsOf("openDocument")).toEqual([["git-azure-devops.workItems", "fabrikam/Web%20Site/7521", "My work items"],
        ["git-azure-devops.pullRequest", `fabrikam/${REPOSITORY}/12`, "!12"], ["git-azure-devops.workItems", "fabrikam/Web%20Site/7499", "My work items"]]);
      expect(page.links).toEqual(["https://dev.azure.com/contoso/_workitems/edit/3"]);
    });

  it("lists the votes Azure DevOps takes, sets the one chosen, and shows the answer in place of the person's reviewer entry", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.voteMethod, new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), 1, "Approved", false).toJson());
    await page.openAsync();

    const choices: string[] = await page.voteAsync("Approve");
    await page.untilAsync(() => !Object.isNull(page.query(".vote-confirm")));
    const confirm: string[] = page.texts(".vote-confirm");
    const asked: boolean = page.requests.methods.includes(AzureDevOpsNames.voteMethod);
    await page.clickAsync("Approve anyway");

    expect([confirm, asked, page.query(".vote-confirm")]).toEqual([
      ["This pull request completes by itself once its policies pass, so this approval may merge it at once. Cancel Approve anyway"], false, null]);
    expect(choices).toEqual(["Approve", "Approve with suggestions", "Wait for author", "Reject", "Reset vote"]);
    expect(page.texts(".vote-note")).toEqual(["Your vote: Approved. Votes and comments go to Azure DevOps as you."]);
    expect([page.requests.methods.at(-1), page.requests.payloads.at(-1)]).toEqual([AzureDevOpsNames.voteMethod, { reference: reference.toJson(), vote: 10 }]);
    expect(page.texts(".reviewer").at(-1)).toBe("M check monalisa@fabrikam.test Approved");
    expect([page.queryAll(".vote.approved").length, page.queryAll(".vote.waiting").length,
      page.queryAll(".vote.rejected").length]).toEqual([2, 1, 0]);
  });

  it("approves from the footer's Approve, and says the person's vote is none yet until they vote", async () => {
    const page = new Page([], HostSignIn.signedIn(new HostAccount("Hubot@Fabrikam.test", null, null, [])));
    const reviewers = [new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), 0, "No vote", false)];
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson());
    page.requests.answer(AzureDevOpsNames.voteMethod, new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), 1, "Approved", false).toJson());
    await page.openAsync();
    const before: string[] = page.texts(".vote-note");

    await page.clickAsync("Approve");
    await page.untilAsync(() => page.texts(".vote-note")[0] !== before[0]);

    expect([before, page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.voteMethod)]).toEqual([
      ["Your vote: none yet. Votes and comments go to Azure DevOps as you."], ["Your vote: Approved. Votes and comments go to Azure DevOps as you."],
      [{ reference: reference.toJson(), vote: 10 }]]);
  });

  it("keeps the first account's vote when the accounts change for a document opened for no account, and reads no accounts", async () => {
    const page = new Page([], HostSignIn.signedIn(new HostAccount("hubot@fabrikam.test", null, null, [])));
    const reviewers = [new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), -0.5, "Waiting for the author", false)];
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson());
    await page.openAsync();
    page.context.raiseEvent(AzureDevOpsNames.accountsChangedEvent, new HostAccountList([new HostAccountEntry(1, HostSignIn.signedOut())]).toJson());
    await page.settleAsync();

    expect([page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.readAccountsMethod)])
      .toEqual([["Your vote: Waiting for the author. Votes and comments go to Azure DevOps as you."], []]);
  });

  it("drops the pull request and a late answer once one of its organization's two accounts signs out, also when no list was known before, and says when the other isn't shown it", async () => {
    for (const [isLate, isKnown] of [[false, true], [true, true], [false, false], [true, false]] as const) {
      const page = new Page();
      const entryOf = (id: number, login: string): HostAccountEntry => new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(login, null, null, [])), "dev.azure.com/fabrikam");
      const lee = entryOf(1, "lee@fabrikam.test");
      if (isKnown)
        AzureDevOpsAccountList.show(page.context, new HostAccountList([lee, entryOf(2, "kim@fabrikam.test")]));
      page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(1).toJson(), new RepositoryAccount(1).toJson());
      const release = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, null);
      page.create();
      await page.untilAskedAsync(AzureDevOpsNames.readPullRequestMethod, 1);
      if (!isLate) {
        release(pullRequest.toJson());
        await page.untilAsync(() => !Object.isNull(page.query("article")));
      }
      AzureDevOpsAccountList.change(page.context, new HostAccountList([lee]));
      await page.untilAskedAsync(AzureDevOpsNames.readPullRequestMethod, 2);
      release(pullRequest.toJson());
      await page.settleAsync();

      expect([page.query("article"), page.queryAll(".title, .reviewer").length]).toEqual([null, 0]);
      expect(wordsOf(page.element)).toContain("This pull request can't be shown.");
      TestBed.resetTestingModule();
    }
  });

  it("keeps the pull request and reads nothing again when another account signs in to its organization, or one of another organization signs out", async () => {
    const page = new Page();
    const entryOf = (id: number, login: string, organization: string): HostAccountEntry =>
      new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(login, null, null, [])), `dev.azure.com/${organization}`);
    const lee = entryOf(1, "lee@fabrikam.test", "fabrikam");
    AzureDevOpsAccountList.show(page.context, new HostAccountList([lee, entryOf(2, "mona@contoso.test", "contoso")]));
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(1).toJson(), new RepositoryAccount(1).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();
    AzureDevOpsAccountList.change(page.context, new HostAccountList([lee, entryOf(3, "kim@fabrikam.test", "fabrikam")]));
    await page.settleAsync();

    expect([Object.isNull(page.query("article")), page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length]).toEqual([false, 1]);
  });

  it("hides the pull request the view kept while another kind of document is in front once one of its organization's two accounts signs out", async () => {
    const page = new Page();
    const entryOf = (id: number, login: string): HostAccountEntry => new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(login, null, null, [])), "dev.azure.com/fabrikam");
    AzureDevOpsAccountList.show(page.context, new HostAccountList([entryOf(1, "lee@fabrikam.test"), entryOf(2, "kim@fabrikam.test")]));
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(1).toJson(), new RepositoryAccount(1).toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), null);
    await page.openAsync();
    page.active.set(false);
    await page.settleAsync();
    const kept: number = page.queryAll(".reviewer").length;
    AzureDevOpsAccountList.change(page.context, new HostAccountList([entryOf(1, "lee@fabrikam.test")]));
    await page.untilAskedAsync(AzureDevOpsNames.readPullRequestMethod, 2);
    await page.settleAsync();

    expect([kept, page.queryAll(".reviewer").length, wordsOf(page.detail)]).toEqual([4, 0, "Open a pull request to see its details here."]);
  });

  it("votes as the account a review request was opened for, showing its vote while it is signed in and none once it signs out, whatever the first account does",
    async () => {
      const page = new Page();
      const hubot = new HostAccount("hubot@fabrikam.test", null, null, []);
      const listOf = (second: HostSignIn): HostAccountList => new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test",
        null, null, []))), new HostAccountEntry(2, second)]);
      const approved = new HostReviewer(new HostPerson("Hubot@Fabrikam.test", null, null), 1, "Approved", false);
      const reviewers = [new HostReviewer(new HostPerson("Hubot@Fabrikam.test", null, null), -0.5, "Waiting for the author", false)];
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson(),
        new HostPullRequest(item, [approved], [], [], false, "", 5, []).toJson());
      page.requests.answer(AzureDevOpsNames.readAccountsMethod, listOf(HostSignIn.signedIn(hubot)).toJson());
      page.requests.answer(AzureDevOpsNames.voteMethod, approved.toJson());
      await page.openAsync(`${INSTANCE}/hubot@fabrikam.test`);
      const threads: GitPullRequestThreadsComponent | undefined = page.fixture?.debugElement.query(By.directive(GitPullRequestThreadsComponent))?.componentInstance;
      const before: string[] = page.texts(".vote-note");

      await page.clickAsync("Approve");
      await page.untilAsync(() => page.texts(".vote-note")[0] !== before[0]);
      const voted: string[] = page.texts(".vote-note");
      page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])).toJson());
      await page.settleAsync();
      const afterFirst: string[] = page.texts(".vote-note");
      page.context.raiseEvent(AzureDevOpsNames.accountsChangedEvent, listOf(HostSignIn.signedOut()).toJson());
      await page.settleAsync();

      expect([threads?.login(), before, voted, afterFirst, page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.voteMethod),
        page.payloadsOf(AzureDevOpsNames.readAccountsMethod)])
        .toEqual(["hubot@fabrikam.test", ["Your vote: Waiting for the author. Votes and comments go to Azure DevOps as you."],
          ["Your vote: Approved. Votes and comments go to Azure DevOps as you."], ["Your vote: Approved. Votes and comments go to Azure DevOps as you."], ["Votes and comments go to Azure DevOps as you."],
          [{ reference: reference.toJson(), vote: 10, login: "hubot@fabrikam.test" }], [null]]);
    });

  it("drops the accounts read of a document opened for an account once it shows a document for no account, and shows the first account's vote", async () => {
    const page = new Page();
    const reviewers = [new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), -0.5, "Waiting for the author", false),
      new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), 1, "Approved", false)];
    const read: JsonValue = new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, read, read);
    const accounts = page.requests.hold(AzureDevOpsNames.readAccountsMethod);
    page.create(`${INSTANCE}/hubot@fabrikam.test`);
    await page.untilAskedAsync(AzureDevOpsNames.readAccountsMethod, 1);
    page.fixture?.componentRef.setInput("instance", INSTANCE);
    await page.untilAskedAsync(AzureDevOpsNames.readSignInMethod, 1);
    accounts(new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, []))),
      new HostAccountEntry(2, HostSignIn.signedIn(new HostAccount("hubot@fabrikam.test", null, null, [])))]).toJson());
    await page.settleAsync();

    expect(page.texts(".vote-note")).toEqual(["Your vote: Waiting for the author. Votes and comments go to Azure DevOps as you."]);
  });

  it("logs a failed read of the accounts for a document opened for an account, and shows no vote of its own", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.fail(AzureDevOpsNames.readAccountsMethod, new WindowFailure("The runtime stopped."));
    await page.openAsync(`${INSTANCE}/hubot@fabrikam.test`);

    expect([page.texts(".vote-note"), page.context.callsOf("log").map(t => String(t[0])).filter(t => t.includes(AzureDevOpsNames.readAccountsMethod)).length])
      .toEqual([["Votes and comments go to Azure DevOps as you."], 1]);
  });

  it("shows the vote of the account fabrikam is read with, a switched pick there, though the first account is signed in to contoso", async () => {
    const page = new Page();
    const kim = new HostAccount("kim@fabrikam.test", null, null, []);
    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])),
      "dev.azure.com/contoso"), new HostAccountEntry(2, HostSignIn.signedIn(new HostAccount("lee@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam"),
    new HostAccountEntry(3, HostSignIn.signedIn(kim), "dev.azure.com/fabrikam")]));
    const reviewers = [new HostReviewer(new HostPerson("lee@fabrikam.test", null, null), -1, "Rejected", false),
      new HostReviewer(new HostPerson("Kim@Fabrikam.test", null, null), 0.5, "Approved with suggestions", false)];
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson());
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(3).toJson());
    await page.openAsync();

    expect([page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.readReferenceAccountMethod)])
      .toEqual([["Your vote: Approved with suggestions. Votes and comments go to Azure DevOps as you."], [reference.toJson()]]);
  });

  it("names the vote of the account it is read with again once the accounts change while it is open, as a pick or a read naming its repository does", async () => {
    const page = new Page();
    const accounts = (): HostAccountList => new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])),
      "dev.azure.com/contoso"), new HostAccountEntry(2, HostSignIn.signedIn(new HostAccount("lee@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam"),
    new HostAccountEntry(3, HostSignIn.signedIn(new HostAccount("kim@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam")]);
    AzureDevOpsAccountList.show(page.context, accounts());
    const reviewers = [new HostReviewer(new HostPerson("lee@fabrikam.test", null, null), -1, "Rejected", false),
      new HostReviewer(new HostPerson("kim@fabrikam.test", null, null), 0.5, "Approved with suggestions", false)];
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson());
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(2).toJson(), new RepositoryAccount(3).toJson());
    await page.openAsync();
    const before: readonly string[] = page.texts(".vote-note");

    AzureDevOpsAccountList.show(page.context, accounts());
    await page.untilAsync(() => page.texts(".vote-note")[0]?.startsWith("Your vote: Approved") === true);

    expect([before, page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.readReferenceAccountMethod).length, page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length])
      .toEqual([["Your vote: Rejected. Votes and comments go to Azure DevOps as you."], ["Your vote: Approved with suggestions. Votes and comments go to Azure DevOps as you."],
        2, 1]);
  });

  it("says it is signed out while no account is signed in to fabrikam, though the first is signed in to contoso, and reads once one is", async () => {
    const page = new Page();
    const mona = HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, []));
    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, mona, "dev.azure.com/contoso")]));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(null).toJson(), new RepositoryAccount(2).toJson());
    await page.openAsync();
    const before: readonly unknown[] = [!Object.isNull(page.query(".signed-out")), page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length];

    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, mona, "dev.azure.com/contoso"),
      new HostAccountEntry(2, HostSignIn.signedIn(new HostAccount("octocat@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam")]));
    await page.untilAsync(() => page.texts(".vote-note").length > 0 && page.texts(".vote-note")[0]?.startsWith("Your vote") === true);

    expect([before, page.query(".signed-out"), page.texts(".vote-note")]).toEqual([[true, 0], null,
      ["Your vote: Approved with suggestions. Votes and comments go to Azure DevOps as you."]]);
  });

  it("says it waits for the system's keyring, offering no sign-in, and reads the pull request by itself once the keyring answers", async () => {
    SystemFixture.show("Linux");
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, HostSignIn.restoring())]));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(null).toJson(), new RepositoryAccount(1).toJson());
    await page.openAsync();
    const waiting: readonly unknown[] = [page.text, page.queryAll("button").length, page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length];

    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1,
      HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam")]));
    await page.untilAsync(() => !Object.isNull(page.query("article")));

    expect(waiting).toEqual(["Waiting for the system's keyring, where your Azure DevOps sign-\u2060in is kept.", 0, 0]);
    expect(page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length).toBe(1);
  });

  it("names no vote of its own for an account the list shows signed out, and drops an account read the accounts' change overtook", async () => {
    const page = new Page();
    const listOf = (second: HostSignIn): HostAccountList => new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test",
      null, null, [])), "dev.azure.com/fabrikam"), new HostAccountEntry(2, second, Object.isNull(second.account) ? null : "dev.azure.com/fabrikam")]);
    AzureDevOpsAccountList.show(page.context, listOf(HostSignIn.signedOut()));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), pullRequest.toJson());
    const first = page.requests.hold(AzureDevOpsNames.readReferenceAccountMethod);
    page.requests.answer(AzureDevOpsNames.readReferenceAccountMethod, new RepositoryAccount(2).toJson());
    page.create();
    await page.untilAskedAsync(AzureDevOpsNames.readReferenceAccountMethod, 1);
    AzureDevOpsAccountList.show(page.context, listOf(HostSignIn.signedOut()));
    await page.untilAskedAsync(AzureDevOpsNames.readReferenceAccountMethod, 2);
    first(new RepositoryAccount(1).toJson());
    await page.settleAsync();

    expect(page.texts(".vote-note")).toEqual(["Votes and comments go to Azure DevOps as you."]);
  });

  it("reads the first account's sign-in for an instance that names no pull request while the accounts are known", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])),
      "dev.azure.com/fabrikam")]));
    page.create("fabrikam/752");
    await page.untilAskedAsync(AzureDevOpsNames.readSignInMethod, 1);
    await page.settleAsync();

    expect(page.payloadsOf(AzureDevOpsNames.readReferenceAccountMethod)).toEqual([]);
  });

  it("logs a failed read of the pull request's account and shows no vote of its own, and passes on a failure that isn't the window's", async () => {
    const page = new Page();
    const accounts = new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa@fabrikam.test", null, null, [])), "dev.azure.com/fabrikam")]);
    AzureDevOpsAccountList.show(page.context, accounts);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.fail(AzureDevOpsNames.readReferenceAccountMethod, new WindowFailure("The runtime stopped."));
    await page.openAsync();
    const logged: number = page.context.callsOf("log").map(t => String(t[0])).filter(t => t.includes(AzureDevOpsNames.readReferenceAccountMethod)).length;
    TestBed.resetTestingModule();
    const other = new Page();
    AzureDevOpsAccountList.show(other.context, accounts);
    other.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    other.requests.fail(AzureDevOpsNames.readReferenceAccountMethod, new RangeError("Unexpected."));
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    other.create();

    expect([page.texts(".vote-note"), logged, await rejection instanceof RangeError]).toEqual([["Votes and comments go to Azure DevOps as you."], 1, true]);
  });

  it("leaves the vote out of the footer when signed out", async () => {
    const page = new Page([], HostSignIn.signedOut());
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();

    expect(page.texts(".vote-note")).toEqual(["Votes and comments go to Azure DevOps as you."]);
  });

  it("shows the person's vote once they sign in anywhere, reading the pull request anew, and the signed-out notice once they sign out", async () => {
    const page = new Page([], HostSignIn.signedOut());
    const reviewers = [new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), 0, "No vote", false)];
    const read: JsonValue = new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, read, read);
    await page.openAsync();
    const before: string[] = page.texts(".vote-note");

    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.waitingInBrowser("https://login.microsoftonline.com/example").toJson());
    await page.settleAsync();
    const whileWaiting: string[] = page.texts(".vote-note");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedIn(new HostAccount("Hubot@Fabrikam.test", null, null, [])).toJson());
    await page.untilAsync(() => page.texts(".vote-note")[0] === "Your vote: none yet. Votes and comments go to Azure DevOps as you.");
    const signedIn: string[] = page.texts(".vote-note");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
    await page.untilAsync(() => !Object.isNull(page.query(".signed-out")));

    expect([before, whileWaiting, signedIn, page.texts(".vote-note"), page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length]).toEqual([
      ["Votes and comments go to Azure DevOps as you."], ["Votes and comments go to Azure DevOps as you."],
      ["Your vote: none yet. Votes and comments go to Azure DevOps as you."], [], 2]);
  });

  it("drops a sign-in read that answers after a sign-in change arrived, so the newer account stays", async () => {
    const page = new Page([], HostSignIn.signedOut());
    const reviewers = [new HostReviewer(new HostPerson("hubot@fabrikam.test", null, null), 0, "No vote", false)];
    const read: JsonValue = new HostPullRequest(item, reviewers, [], [], false, "", 5, []).toJson();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, read, read);

    page.create();
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedIn(new HostAccount("Hubot@Fabrikam.test", null, null, [])).toJson());
    await page.settleAsync();
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.requests.methods.includes(AzureDevOpsNames.readSignInMethod), page.texts(".vote-note")]).toEqual([true,
      ["Your vote: none yet. Votes and comments go to Azure DevOps as you."]]);
  });

  it("logs a sign-in read the window fails and leaves the vote out of the footer", async () => {
    const page = new Page([], new WindowFailure("The runtime stopped."));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();

    expect([page.texts(".vote-note"), page.context.callsOf("log").map(t => t[0])]).toEqual([["Votes and comments go to Azure DevOps as you."],
      ["The Azure DevOps module's git-azure-devops.readSignIn request failed: WindowFailure: The runtime stopped."]]);
  });

  it("rethrows a sign-in read's failure that isn't the window's", async () => {
    const page = new Page([], new RangeError("Unexpected."));
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    page.create("fabrikam/752");

    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("shows the Complete panel in the view for an open pull request, and reads the pull request again once it completes, with no panel once merged", async () => {
    const page = new Page();
    const merged = new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Merged, item.title, URL, null, CREATED, CREATED, 0, item.changes);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [], [], false, "", 5, []).toJson(),
      new HostPullRequest(merged, [], [], [], false, "", 5, []).toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".complete-merge:not([disabled])")));
    const panel: boolean = !Object.isNull(page.detail.querySelector("nol-git-azure-devops-complete"));

    await page.clickAsync("Complete merge");
    page.find(".confirm-action").click();
    await page.untilAsync(() => !Object.isNull(page.query(".page")) && Object.isNull(page.query("nol-git-azure-devops-complete")));

    expect([panel, page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length]).toEqual([true, 2]);
  });

  it("sets auto-complete from the view's Complete panel after its one confirm, then reads the pull request again and offers to cancel it there, the footer keeping"
    + " only the vote", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), new HostPullRequest(item, [], [], [], true, "", 5, []).toJson());
    page.requests.answer(AzureDevOpsNames.setAutoCompleteMethod, null);
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".set-auto-complete:not([disabled])")));

    page.find(".set-auto-complete").click();
    await page.settleAsync();
    const confirm: string[] = page.texts(".complete-panel .confirm-text");
    page.find(".confirm-action").click();
    await page.untilAsync(() => !Object.isNull(page.query(".cancel-auto-complete")));
    const footer: Element | null = page.element.querySelector(".set-auto-complete, .cancel-auto-complete");

    expect([footer, !Object.isNull(page.detail.querySelector(".complete-panel .cancel-auto-complete"))]).toEqual([null, true]);
    expect(confirm).toEqual(["Set !752 to complete by itself with Merge, no fast-forward into main once its policies pass, then deletes users/monalisa/7521-export-notes? "
      + "Azure DevOps then merges it as you, without asking again."]);
    expect([page.payloadsOf(AzureDevOpsNames.setAutoCompleteMethod).length, page.payloadsOf(AzureDevOpsNames.readPullRequestMethod).length,
      page.query(".set-auto-complete")]).toEqual([1, 2, null]);
  });

  it("holds Set auto-complete while the panel's message is blank, and shows none once the pull request merges", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".set-auto-complete:not([disabled])")));

    const message = page.find(".message");
    if (!(message instanceof HTMLTextAreaElement))
      throw new Error("No message field is shown.");
    message.value = " ";
    message.dispatchEvent(new Event("input"));
    await page.settleAsync();
    const held: boolean = page.find(".set-auto-complete").hasAttribute("disabled");
    message.value = "Merged PR 752";
    message.dispatchEvent(new Event("input"));
    await page.settleAsync();
    await page.clickAsync("Complete merge");
    page.find(".confirm-action").click();
    await page.untilAsync(() => !Object.isNull(page.query(".page")) && Object.isNull(page.query("nol-git-azure-devops-complete")));

    expect([held, page.query(".set-auto-complete, .cancel-auto-complete")]).toEqual([true, null]);
  });

  it("pulls the target branch in the folder the person named once the pull request reads as merged, and posts that it pulled", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus());
    page.requests.answer(GitNames.pullMethod, null);
    const noticed: Promise<void> = ActionNotices.answerAsync(page.context, 1);

    await page.completeWithPullAsync();
    await noticed;

    expect([ActionNotices.posted(page.context), page.payloadsOf(GitNames.pullMethod), page.query("[role=alert]")]).toEqual([[ActionNotices.done("Pull", "Pulled main here.")],
      [new GitPullParams("/work/site", "f-main").toJson()], null]);
  });

  it("pulls nothing when Azure DevOps hasn't merged the pull request yet, and posts a warning saying so", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), opened.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus());
    const noticed: Promise<void> = ActionNotices.answerAsync(page.context, 1);

    await page.completeWithPullAsync();
    await noticed;

    expect([ActionNotices.posted(page.context), page.requests.methods.includes(GitNames.pullMethod)]).toEqual([
      [ActionNotices.warned("Pull", "Azure DevOps hasn't merged it yet, so main wasn't pulled here.")], false]);
  });

  it.each([["is on another branch", cloneStatus("feature")],
    ["no longer tracks the target branch", cloneStatus("main", "origin/release")]] as const)("pulls nothing when the folder %s since Complete merge, and posts why", async (_, status) => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), status);
    const noticed: Promise<void> = ActionNotices.answerAsync(page.context, 1);

    await page.completeWithPullAsync();
    await noticed;

    expect([ActionNotices.posted(page.context), page.requests.methods.includes(GitNames.pullMethod)]).toEqual([
      [ActionNotices.failed("Pull", "The folder isn't on main any more, so it wasn't pulled.")], false]);
  });

  it("pulls nothing when the open folder changed since Complete merge, and posts why", async () => {
    const page = new Page();
    const folder = signal<string | null>("/work/site");
    onTestFinished(GitFolder.provide(new FakeWindowPartContext(), folder));
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    const release = page.requests.hold(AzureDevOpsNames.completePullRequestMethod);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus());
    await page.openAsync();
    await page.untilAsync(() => !Object.isNull(page.query(".pull-after")) && !Object.isNull(page.query(".complete-merge:not([disabled])")));

    page.find(".pull-after input").click();
    await page.settleAsync();
    await page.clickAsync("Complete merge");
    page.find(".confirm-action").click();
    await page.untilAsync(() => !Object.isNull(page.query(".complete-merge[disabled]")));
    const noticed: Promise<void> = ActionNotices.answerAsync(page.context, 1);
    folder.set("/work/other");
    release(null);
    await noticed;

    expect([ActionNotices.posted(page.context), page.requests.methods.includes(GitNames.pullMethod)]).toEqual([
      [ActionNotices.failed("Pull", "The open folder changed since Complete merge, so main wasn't pulled.")], false]);
  });

  it.each([["the runtime's sentence", new RuntimeRequestException(FailureCode.Conflict, "Pull failed: local changes would be overwritten."),
    "Pull failed: local changes would be overwritten."], ["that Git didn't answer", new WindowFailure("The runtime stopped."),
    "Git didn't answer, so main may not be pulled here."]] as const)("posts %s as an error notification titled Pull when the pull fails, never pulling again by itself", async (_, error, shown) => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus());
    page.requests.fail(GitNames.pullMethod, error);
    const noticed: Promise<void> = ActionNotices.answerAsync(page.context, 1);

    await page.completeWithPullAsync();
    await noticed;

    expect([ActionNotices.posted(page.context), page.payloadsOf(GitNames.pullMethod).length, page.context.callsOf("log").map(t => t[0])]).toEqual([[ActionNotices.failed("Pull", shown)], 1,
      [`The Azure DevOps module's git.pull request failed: ${String(error)}`]]);
  });

  it("drops a pull's outcome once the page shows another pull request", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson(), otherPullRequest(ReferenceState.Open).toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus(), cloneStatus());
    const release = page.requests.hold(GitNames.pullMethod);

    await page.completeWithPullAsync();
    await page.untilAskedAsync(GitNames.pullMethod, 1);
    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => page.texts(".title")[0] === "Another change");
    release(null);
    await page.settleAsync();

    expect([ActionNotices.posted(page.context), page.query("[role=alert]")]).toEqual([[], null]);
  });

  it("pulls nothing for a pull request the page left before its read after Complete merge came", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson());
    const release = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, otherPullRequest(ReferenceState.Merged).toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus());

    await page.completeWithPullAsync();
    await page.untilAskedAsync(AzureDevOpsNames.readPullRequestMethod, 2);
    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => page.texts(".title")[0] === "Another change");
    release(merged.toJson());
    await page.settleAsync();

    expect([page.payloadsOf(GitNames.statusMethod).length, page.requests.methods.includes(GitNames.pullMethod), ActionNotices.posted(page.context)])
      .toEqual([1, false, []]);
  });

  it("rethrows a pull's failure that isn't the window's", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, opened.toJson(), merged.toJson());
    page.requests.answer(AzureDevOpsNames.completePullRequestMethod, null);
    page.requests.answer(GitNames.statusMethod, cloneStatus(), cloneStatus());
    page.requests.fail(GitNames.pullMethod, new RangeError("Unexpected."));
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();

    await page.completeWithPullAsync();

    expect(await rejection).toBeInstanceOf(RangeError);
  });

  it("shows no Complete panel for a draft", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Draft,
      item.title, URL, null, CREATED, null, 0, item.changes), [], [], [], false, "", 5, []).toJson());
    await page.openAsync();

    expect([page.query("nol-git-azure-devops-complete"), page.requests.methods.includes(AzureDevOpsNames.readMergeTypesMethod)]).toEqual([null, false]);
  });

  it("sends a vote that doesn't approve an auto-completing pull request at once, and sets no approval the person cancels or leaves", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.voteMethod, new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), -1, "Rejected", false).toJson());
    await page.openAsync();

    await page.voteAsync("Approve with suggestions");
    await page.untilAsync(() => !Object.isNull(page.query(".vote-confirm")));
    await page.clickAsync("Cancel");
    const cancelled: boolean = Object.isNull(page.query(".vote-confirm"));
    await page.voteAsync("Reject");
    await page.settleAsync();
    const rejected: boolean = Object.isNull(page.query(".vote-confirm"));
    await page.voteAsync("Approve");
    await page.untilAsync(() => !Object.isNull(page.query(".vote-confirm")));
    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.settleAsync();

    expect([cancelled, rejected, page.query(".vote-confirm")]).toEqual([true, true, null]);
    expect(page.requests.payloads.filter(t => Object.isObject(t) && "vote" in t)).toEqual([{ reference: reference.toJson(), vote: -10 }]);
  });

  it("adds the person under Reviewers when they weren't one, and holds the menu while the vote runs", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [], [], false, "", 5, []).toJson());
    const release = page.requests.hold(AzureDevOpsNames.voteMethod);
    await page.openAsync();

    await page.voteAsync("Wait for author");
    await page.untilAsync(() => page.find(".vote-menu").hasAttribute("disabled"));
    const held: boolean = page.find(".vote-menu").hasAttribute("disabled");
    release(new HostReviewer(new HostPerson("octocat@fabrikam.test", null, null), -0.5, "Waiting for the author", false).toJson());
    await page.untilAsync(() => !page.find(".vote-menu").hasAttribute("disabled"));

    expect([held, page.requests.payloads.at(-1)]).toEqual([true, { reference: reference.toJson(), vote: -5 }]);
    expect(page.texts(".reviewer")).toEqual(["O schedule octocat@fabrikam.test Waiting for the author"]);
  });

  it("posts the runtime's sentence, or that Azure DevOps didn't answer, as an error notification titled by the vote, and nothing for a vote that goes through", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    const cannotVote = "The Azure DevOps token can't vote on pull requests; it needs the Code (Read & write) scope.";
    page.requests.fail(AzureDevOpsNames.voteMethod, new RuntimeRequestException(FailureCode.Unauthorized, cannotVote));
    page.requests.fail(AzureDevOpsNames.voteMethod, new WindowFailure("The runtime stopped."));
    page.requests.answer(AzureDevOpsNames.voteMethod, new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), 0, "No vote", false).toJson());
    await page.openAsync();

    const refused: Promise<void> = ActionNotices.answerAsync(page.context, 1);
    await page.voteAsync("Reject");
    await refused;
    await page.untilAsync(() => !page.find(".vote-menu").hasAttribute("disabled"));
    const unanswered: Promise<void> = ActionNotices.answerAsync(page.context, 2);
    await page.voteAsync("Reset vote");
    await unanswered;
    await page.untilAsync(() => !page.find(".vote-menu").hasAttribute("disabled"));
    await page.voteAsync("Reset vote");
    await page.untilAsync(() => page.payloadsOf(AzureDevOpsNames.voteMethod).length === 3 && !page.find(".vote-menu").hasAttribute("disabled"));

    expect([ActionNotices.posted(page.context), page.query("[role=alert]")]).toEqual([[ActionNotices.failed("Reject", cannotVote),
      ActionNotices.failed("Reset vote", "Azure DevOps didn't answer, so this may have gone through. Refresh before you try again.")], null]);
  });

  it.each([["answer", false], ["failure", true]] as const)("drops a vote's %s for a document instance it left", async (_, isFailure) => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    const read = page.requests.hold(AzureDevOpsNames.readPullRequestMethod);
    let finish: () => void;
    if (isFailure) {
      const fail = page.requests.holdFailure(AzureDevOpsNames.voteMethod);
      finish = () => fail(new WindowFailure("The runtime stopped."));
    }
    else {
      const release = page.requests.hold(AzureDevOpsNames.voteMethod);
      finish = () => release(new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), 1, "Approved", false).toJson());
    }
    await page.openAsync();

    await page.voteAsync("Reject");
    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => !Object.isNull(page.query("[role=status]")));
    finish();
    read(pullRequest.toJson());
    await page.untilAsync(() => !Object.isNull(page.query(".page")));

    expect([page.texts(".reviewer").at(-1), ActionNotices.posted(page.context), page.find(".vote-menu").hasAttribute("disabled")])
      .toEqual(["M close monalisa@fabrikam.test Rejected", [], false]);
  });

  it("opens a search under Reviewers from its button, lists the reviewer it adds and closes, and closes on another click or document", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, new HostPullRequest(item, [], [], [], false, "", 5, []).toJson(), pullRequest.toJson());
    page.requests.answer(AzureDevOpsNames.searchPeopleMethod, [{ descriptor: "aad.TW9uYQ", name: "Mona Lisa", login: "monalisa@fabrikam.test", isGroup: false }]);
    page.requests.answer(AzureDevOpsNames.addReviewerMethod, new HostReviewer(new HostPerson("monalisa@fabrikam.test", null, null), 0, "No vote", false).toJson());
    await page.openAsync();
    const button = (): HTMLElement => page.find(".add-reviewer");

    button().click();
    await page.settleAsync();
    const opened: string | null = button().getAttribute("aria-pressed");
    const field = page.find("nol-git-azure-devops-add-reviewer input");
    if (!(field instanceof HTMLInputElement))
      throw new Error("No search field is shown.");
    field.value = "mon";
    field.dispatchEvent(new Event("input"));
    await page.settleAsync();
    page.find("nol-git-azure-devops-add-reviewer .person").click();
    await page.untilAsync(() => Object.isNull(page.query("nol-git-azure-devops-add-reviewer")));
    const reviewers: string[] = page.texts(".reviewer");
    button().click();
    await page.settleAsync();
    button().click();
    await page.settleAsync();
    const closed: boolean = Object.isNull(page.query("nol-git-azure-devops-add-reviewer"));
    button().click();
    await page.settleAsync();
    page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
    await page.untilAsync(() => Object.isNull(page.query("nol-git-azure-devops-add-reviewer")));
    await page.untilAsync(() => !Object.isNull(page.query(".page")));

    expect([opened, reviewers, closed, page.query("nol-git-azure-devops-add-reviewer"), button().getAttribute("aria-pressed")])
      .toEqual(["true", ["M monalisa@fabrikam.test No vote yet · optional"], true, null, "false"]);
  });

  it("closes the search when it asks to", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    await page.openAsync();

    page.find(".add-reviewer").click();
    await page.settleAsync();
    page.find("nol-git-azure-devops-add-reviewer input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await page.settleAsync();

    expect([page.query("nol-git-azure-devops-add-reviewer"), page.find(".add-reviewer").getAttribute("aria-pressed")]).toEqual([null, "false"]);
  });

  it("rethrows a vote's failure that isn't the window's", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
    page.requests.fail(AzureDevOpsNames.voteMethod, new RangeError("Unexpected."));
    await page.openAsync();
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();

    await page.voteAsync("Reject");
    await page.settleAsync();

    expect(await rejection).toEqual(new RangeError("Unexpected."));
  });

  describe("Go to line on a comment thread", () => {
    const COMMON: string = "fedcba9876543210fedcba9876543210fedcba98";
    const thread: HostThread = new HostThread(5, ThreadStatus.Active, "/src/app.ts", 41,
      [new HostComment(1, null, new HostPerson("octocat@fabrikam.test", null, null), CREATED, "Is this the right default?")]);
    const threadPage: string = `${URL}?_a=files&path=%2Fsrc%2Fapp.ts&discussionId=5`;
    const appDiff: GitDiff = new GitDiff([new DiffFile("src/app.ts", undefined, "src/app.ts", undefined, FileChange.Modified, null, null, false, null,
      [new DiffHunk(40, 1, 40, 2, "", [new DiffLine(LineKind.Context, 40, 40, "const a = 1;"), new DiffLine(LineKind.Added, null, 41, "const b = 2;")])], false)],
    0, 0, false);

    function cloned(diff: GitDiff): Page {
      onTestFinished(GitFolder.provide(new FakeWindowPartContext(), signal("/work/site")));
      const page = new Page([thread]);
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
      page.requests.answer(AzureDevOpsNames.readPullRequestChangesMethod, new HostPullRequestFiles(COMMIT, COMMON, [new HostPullRequestFile("src/app.ts",
        FileChangeKind.Modified, null)], false).toJson());
      page.requests.otherwise(GitNames.statusMethod, cloneStatus());
      page.requests.answer(GitNames.commitDetailMethod, {}, {});
      page.requests.answer(GitNames.diffTotalsMethod, new DiffTotals(1, 1, 0).toJson());
      page.requests.answer(GitNames.diffMethod, diff.toJson());
      page.context.answer("openLinkAsync", async () => undefined);
      return page;
    }

    it("shows the thread's line in the Files tab's changes from local Git when the open repository is the pull request's", async () => {
      const page = cloned(appDiff);
      await page.openAsync();
      await page.untilAsync(() => !Object.isNull(page.query(".go-to-line")));

      await page.clickAsync("Go to line");
      await page.untilAsync(() => !Object.isNull(page.query(".marked-line")));

      expect([page.texts(".tab.on"), page.queryAll(".marked-line").map(t => t.textContent), page.links]).toEqual([["Files 1"], ["+const b = 2;"], []]);
    });

    it("opens the thread on Azure DevOps when the changes from local Git don't hold its file", async () => {
      const page = cloned(new GitDiff([], 0, 0, false));
      await page.openAsync();
      await page.untilAsync(() => !Object.isNull(page.query(".go-to-line")));

      await page.clickAsync("Go to line");
      await page.untilAsync(() => page.links.length > 0);

      expect([page.texts(".tab.on"), page.links]).toEqual([["Files 1"], [threadPage]]);
    });

    it("opens the thread on Azure DevOps when no repository of the pull request's is open", async () => {
      const away = new Page([thread]);
      away.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson());
      away.context.answer("openLinkAsync", async () => undefined);
      await away.openAsync();
      await away.untilAsync(() => !Object.isNull(away.query(".go-to-line")));

      await away.clickAsync("Go to line");
      await away.untilAsync(() => away.links.length > 0);

      expect([away.texts(".tab.on"), away.links, away.query("nol-git-pull-request-files")]).toEqual([["Overview"], [threadPage], null]);
    });

    it("does nothing for a Go to line whose repository check ends after the page shows another pull request", async () => {
      onTestFinished(GitFolder.provide(new FakeWindowPartContext(), signal("/work/site")));
      const page = new Page([thread]);
      page.requests.answer(AzureDevOpsNames.readPullRequestMethod, pullRequest.toJson(), otherPullRequest(ReferenceState.Open).toJson());
      page.requests.otherwise(GitNames.statusMethod, cloneStatus());
      page.context.answer("openLinkAsync", async () => undefined);
      await page.openAsync();
      await page.untilAsync(() => !Object.isNull(page.query(".go-to-line")));
      const checked: number = page.payloadsOf(GitNames.statusMethod).length;
      const release = page.requests.hold(GitNames.statusMethod);
      page.find(".go-to-line").click();
      await page.untilAskedAsync(GitNames.statusMethod, checked + 1);

      page.fixture?.componentRef.setInput("instance", `fabrikam/${REPOSITORY}/7`);
      await page.untilAsync(() => page.texts(".title")[0] === "Another change");
      release(cloneStatus());
      await Promise.allSettled(page.requests.answered);
      await page.settleAsync();

      expect([page.texts(".tab.on"), page.links, page.query("nol-git-pull-request-files")]).toEqual([["Overview"], [], null]);
    });

    it("opens nothing for a line the Files tab couldn't show when no Go to line waits for it", async () => {
      const page = cloned(appDiff);
      await page.openAsync();
      await page.clickAsync("Files");
      await page.untilAsync(() => !Object.isNull(page.query("nol-git-pull-request-files")));
      const files: GitPullRequestFilesComponent = page.fixture?.debugElement.query(By.directive(GitPullRequestFilesComponent))?.componentInstance;

      files.unrevealed.emit(new GitFileLine("src/app.ts", 41));
      await page.settleAsync();

      expect([page.texts(".tab.on"), page.links]).toEqual([["Files 1"], []]);
    });
  });
});
