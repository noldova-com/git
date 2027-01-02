/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ApplicationRef, ChangeDetectorRef, createComponent, EnvironmentInjector, Injector, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FailureCode, NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { LinkPlace, NotificationHandle, RuntimeRequestException, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { AccountPick, BranchPullRequest, BranchQuery, CheckState, DeviceCode, FolderQuery, HostAccount, HostAccountEntry, HostAccountList, HostActivityReference, HostChanges, HostCheck,
  HostItem, HostReference, HostReferenceList, HostSignIn, PullRequestFollow, ReferenceKind,
  ReferenceState, RepositoryAccount, RepositoryQuery } from "@noldova/git.hosting.protocol";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { ClipboardWriter } from "@noldova/ui.components.angular";
import { ClipboardWriterFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { GitHubHostRowComponent } from "../../../../src/app/components/github-host-row/github-host-row.component.ts";
import { AccountEvents } from "../../../../src/app/services/account-events.ts";
import { ChangedRuns } from "../../../../src/app/services/changed-runs.ts";
import { GitHubAccountList } from "../../../../src/app/services/github-account-list.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { SystemFixture } from "../../../fixtures/system.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

const HEAD: string = "0123456789abcdef0123456789abcdef01234567";
const remote: GitRemote = new GitRemote("origin", "github.com", "example-owner/example-repository", RemoteTransport.Https);
const account: HostAccount = new HostAccount("example-user", null, null, ["repo"]);
const code: DeviceCode = new DeviceCode("WDJB-MJHT", "https://github.com/login/device", 1_800_000_872_000);
const signedIn: HostSignIn = HostSignIn.signedIn(account);
const pullRequest: HostItem = new HostItem(new HostReference("git-github", "example-owner", "example-repository", 7), ReferenceKind.PullRequest, ReferenceState.Open,
  "Sample pull request title", "https://github.com/example-owner/example-repository/pull/7", null, 1_800_000_000_000, null, 0, new HostChanges(1, 0, 1, "feature/readme", "main", HEAD));
const runs: string = "https://github.com/example-owner/example-repository/actions/runs/";
const checks: readonly HostCheck[] = [
  new HostCheck("Linux x64", CheckState.Succeeded, `${runs}1`),
  new HostCheck("Lint", CheckState.Neutral, null),
  new HostCheck("macOS arm64", CheckState.Running, `${runs}2`),
  new HostCheck("Pages", CheckState.Queued, `${runs}3`),
  new HostCheck("Windows x64", CheckState.Failed, `${runs}4`)
];
const answer: BranchPullRequest = new BranchPullRequest(pullRequest, checks);
const none: BranchPullRequest = new BranchPullRequest(null, []);
const finished: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Linux x64", CheckState.Succeeded, `${runs}1`)]);
const lee: HostSignIn = HostSignIn.signedIn(new HostAccount("lee", null, null, ["repo"]));
const repository: RepositoryQuery = new RepositoryQuery("github.com", "example-owner/example-repository");
const folder: FolderQuery = new FolderQuery("/work/example-repository", "origin");

function accountsOf(...signIns: HostSignIn[]): HostAccountList {
  return new HostAccountList(signIns.map((t, i) => new HostAccountEntry(i + 1, t)));
}

// The row in a second window: the same view under that window's own context, gone when the test ends, however it ends.
function openBeside(page: Page): HTMLElement {
  const element: HTMLElement = document.body.appendChild(document.createElement("div"));
  onTestFinished(() => element.remove());
  const row = createComponent(GitHubHostRowComponent, { hostElement: element, environmentInjector: TestBed.inject(EnvironmentInjector), elementInjector: Injector.create({
    providers: [{ provide: WindowPartTokens.context, useValue: page.context }, { provide: WindowPartTokens.shown, useValue: page.shown }] }) });
  onTestFinished(() => row.destroy());
  for (const [name, value] of Object.entries({ folder: "/work/example-repository", branch: "feature/readme", head: HEAD, remote }))
    row.setInput(name, value);
  TestBed.inject(ApplicationRef).attachView(row.hostView);
  return element;
}

function menuRows(): string[][] {
  return [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")].map(t => [t.querySelector(".nol-menu-item-label")?.textContent?.trim() ?? "",
    t.getAttribute("aria-checked") ?? ""]);
}

function wordsOf(node: Node): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); !Object.isNull(text); text = walker.nextNode())
    words.push((text.textContent ?? "").trim());
  return words.filter(t => t.length > 0).join(" ").replace(/\s+/g, " ");
}

class Page {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly browser = { placeFor: (): LinkPlace => LinkPlace.InApp, openAsync: (): Promise<void> => Promise.resolve() };
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public readonly shown: WritableSignal<boolean> = signal<boolean>(true);
  public fixture: ComponentFixture<GitHubHostRowComponent> | null = null;

  public constructor() {
    this.requests.always(GitHubNames.useFolderMethod, new RepositoryAccount(null).toJson());
    this.requests.setAside(GitHubNames.followPullRequestsMethod, new HostReferenceList([]).toJson());
  }

  public static pullRequestIn(state: ReferenceState, reference: HostReference = pullRequest.reference): BranchPullRequest {
    return new BranchPullRequest(new HostItem(reference, ReferenceKind.PullRequest, state, pullRequest.title, pullRequest.url, null, 1_800_000_000_000,
      state === ReferenceState.Merged ? 1_800_000_000_000 : null, 0, pullRequest.changes), []);
  }

  public get followed(): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => t[0] === GitHubNames.followPullRequestsMethod)
      .map(t => PullRequestFollow.fromJson(t[1]).references.map(u => u.text).join());
  }

  public get element(): HTMLElement {
    const element = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get clipboard(): string[] {
    const writer = TestBed.inject(ClipboardWriter);
    return writer instanceof ClipboardWriterFixture ? writer.texts : [];
  }

  public refuseClipboard(): void {
    const writer = TestBed.inject(ClipboardWriter);
    if (writer instanceof ClipboardWriterFixture)
      writer.answer = (): Promise<boolean> => Promise.resolve(false);
  }

  public get text(): string {
    return wordsOf(this.element);
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public get links(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => t[0]);
  }

  public get places(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => {
      const options = t[1];
      return Object.isObject(options) && "place" in options ? options.place : this.browser.placeFor();
    });
  }

  public registerInAppBrowser(): void {
    this.context.registerInAppBrowser(this.browser);
  }

  public async openAsync(first: HostSignIn | null, branch: string | null = "feature/readme", where: GitRemote = remote): Promise<this> {
    this.create(first, branch, where);
    await this.settleAsync();
    return this;
  }

  public create(first: HostSignIn | null, branch: string | null = "feature/readme", where: GitRemote = remote): void {
    if (!Object.isNull(first))
      this.requests.answer(GitHubNames.readSignInMethod, first.toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }, { provide: WindowPartTokens.shown, useValue: this.shown }] });
    this.fixture = TestBed.createComponent(GitHubHostRowComponent);
    this.fixture.componentRef.setInput("folder", "/work/example-repository");
    this.fixture.componentRef.setInput("branch", branch);
    this.fixture.componentRef.setInput("head", HEAD);
    this.fixture.componentRef.setInput("remote", where);
    this.fixture.autoDetectChanges();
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
    await this.fixture?.whenStable();
  }

  public async setAsync(name: string, value: unknown): Promise<void> {
    this.fixture?.componentRef.setInput(name, value);
    await this.settleAsync();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(wordsOf);
  }

  public find(selector: string): HTMLElement {
    const found = this.element.querySelector(selector);
    if (!(found instanceof HTMLElement))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public async clickAsync(label: string): Promise<void> {
    const found = [...this.element.querySelectorAll("button")].find(t => (t.textContent ?? "").includes(label) || t.getAttribute("aria-label") === label);
    if (Object.isUndefined(found))
      throw new Error(`No button reads ${label}.`);
    found.click();
    await this.settleAsync();
  }

  public async clickElementAsync(selector: string): Promise<void> {
    this.find(selector).click();
    await this.settleAsync();
  }
}

async function focusedAfterAsync(page: Page, label: string): Promise<string> {
  [...page.element.querySelectorAll("button")].find(t => (t.textContent ?? "").includes(label))?.focus();
  await page.clickAsync(label);
  return Object.isNull(document.activeElement) ? "" : wordsOf(document.activeElement);
}

describe("GitHubHostRowComponent", () => {
  it("reads the branch's pull request for the remote's repository, the branch and HEAD, once signed in", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect(page.requests.methods).toEqual([GitHubNames.readSignInMethod, GitHubNames.useFolderMethod, GitHubNames.readBranchPullRequestMethod]);
    expect(page.requests.payloads).toEqual([null, folder.toJson(), new BranchQuery("github.com", "example-owner/example-repository", "feature/readme", HEAD).toJson()]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
    expect(page.find(".state").getAttribute("aria-label")).toBe("Open");
  });

  it("lists the checks worst first, each with its state, and failed and passed checks in their colours' classes", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect(page.texts(".check")).toEqual(["cancel Windows x64 Failed", "macOS arm64 Running", "radio_button_unchecked Pages Queued",
      "check_circle Linux x64 Passed", "block Lint Skipped"]);
    expect([...page.element.querySelectorAll(".check")].map(t => [t.classList.contains("failed"), t.classList.contains("ok")]))
      .toEqual([[true, false], [false, false], [false, false], [false, true], [false, false]]);
    expect(page.texts("button.name")).toEqual(["Windows x64", "macOS arm64", "Pages", "Linux x64"]);
    expect(page.texts("span.name")).toEqual(["Lint"]);
  });

  it("opens the pull request from its title and its open button, and a check's run from its name, where the Links setting says, and says, logs and opens again a link that doesn't open", async () => {
    const page = new Page();
    page.registerInAppBrowser();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync(signedIn);

    await page.clickElementAsync(".title");
    await page.clickAsync("Open on GitHub");
    await page.clickElementAsync("button.name");
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("The link was refused.");
    });
    await page.clickElementAsync(".title");
    const failed = page.texts("[role=alert]");
    page.context.answer("openLinkAsync", async () => undefined);
    await page.clickAsync("Open the page again");

    expect(page.links).toEqual([pullRequest.url, pullRequest.url, `${runs}4`, pullRequest.url, pullRequest.url]);
    expect(page.places).toEqual([LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp]);
    expect(failed).toEqual(["error The page couldn't be opened; the app's log has the details. Open the page again"]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
    expect(page.logs).toEqual([`The GitHub module couldn't open ${pullRequest.url}: WindowFailure: The link was refused.`]);
  });

  it("opens a job's check in the app, and one on another server on its own page", async () => {
    const page = new Page();
    const other: string = "https://ghe.example.com/example-owner/example-repository/actions/runs/7/job/8";
    page.context.answer("openDocument", () => undefined);
    page.context.answer("openLinkAsync", async () => undefined);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, new BranchPullRequest(pullRequest,
      [new HostCheck("Windows x64", CheckState.Failed, `${runs}4/job/5`), new HostCheck("Linux x64", CheckState.Succeeded, other)]).toJson());
    await page.openAsync(signedIn);
    await page.clickAsync("Windows x64");
    await page.clickAsync("Linux x64");

    expect([page.context.callsOf("openDocument"), page.links]).toEqual([[["git-github.run", "github.com/example-owner/example-repository/4", "Windows x64"]], [other]]);
  });

  it("shows a pull request with no checks without a checks list", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, new BranchPullRequest(pullRequest, []).toJson());
    await page.openAsync(signedIn);

    expect([page.texts(".title"), page.element.querySelector(".checks")]).toEqual([["#7 Sample pull request title"], null]);
  });

  it("says the branch has no pull request when GitHub has none", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, none.toJson());
    await page.openAsync(signedIn);

    expect(page.text).toBe("No pull request for this branch");
  });

  it("says a detached HEAD has no pull request, without asking", async () => {
    const page = new Page();
    await page.openAsync(signedIn, null);

    expect([page.text, page.requests.methods]).toEqual(["No pull request for this branch", [GitHubNames.readSignInMethod]]);
  });

  it("doesn't ask for a remote with no host or path", async () => {
    const page = new Page();
    await page.openAsync(signedIn, "feature/readme", new GitRemote("origin", null, null, RemoteTransport.Other));

    expect([page.text, page.requests.methods]).toEqual(["No pull request for this branch", [GitHubNames.readSignInMethod]]);
  });

  it("says it is reading until GitHub answers", async () => {
    const page = new Page();
    const release = page.requests.hold(GitHubNames.readBranchPullRequestMethod);
    page.create(signedIn);
    await page.requests.askedAsync(3);
    await page.untilAsync(() => page.text === "Reading this branch's pull request on GitHub.");
    const reading = [page.requests.methods, page.text];
    release(answer.toJson());
    await page.settleAsync();

    expect(reading).toEqual([[GitHubNames.readSignInMethod, GitHubNames.useFolderMethod, GitHubNames.readBranchPullRequestMethod],
      "Reading this branch's pull request on GitHub."]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("says it is reading while the sign-in is still unknown", async () => {
    const page = new Page();
    const release = page.requests.hold(GitHubNames.readSignInMethod);
    page.create(null);

    await page.requests.askedAsync(1);
    await page.untilAsync(() => page.text === "Reading this branch's pull request on GitHub.");
    release(HostSignIn.signedOut().toJson());
    await page.settleAsync();
    expect(page.text).toContain("Sign in to GitHub to see this branch's pull request and its checks.");
  });

  it("says it waits for the system's keyring, offering no sign-in, and reads the pull request by itself once the keyring answers", async () => {
    SystemFixture.show("Linux");
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.restoring());
    const waiting = [page.text, page.element.querySelectorAll("button").length, page.requests.methods];
    page.context.raiseEvent(GitHubNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect(waiting).toEqual(["Waiting for the system's keyring, where your GitHub sign-\u2060in is kept.", 0, [GitHubNames.readSignInMethod]]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("reads again when the branch or HEAD changes, and drops an answer for a branch it has left", async () => {
    const page = new Page();
    const release = page.requests.hold(GitHubNames.readBranchPullRequestMethod);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, none.toJson(), answer.toJson());
    page.create(signedIn);
    await page.requests.askedAsync(3);
    page.fixture?.componentRef.setInput("branch", "feature/other");
    await page.untilAsync(() => page.text === "No pull request for this branch");
    release(answer.toJson());
    await page.settleAsync();
    const left = page.text;
    await page.setAsync("head", "fedcba9876543210fedcba9876543210fedcba98");

    expect(left).toBe("No pull request for this branch");
    expect(page.requests.payloads.slice(2)).toEqual([
      new BranchQuery("github.com", "example-owner/example-repository", "feature/readme", HEAD).toJson(),
      new BranchQuery("github.com", "example-owner/example-repository", "feature/other", HEAD).toJson(),
      new BranchQuery("github.com", "example-owner/example-repository", "feature/other", "fedcba9876543210fedcba9876543210fedcba98").toJson()
    ]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("asks nothing again and keeps the card for a new but equal remote", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    await page.setAsync("remote", new GitRemote("origin", "github.com", "example-owner/example-repository", RemoteTransport.Https));

    expect([page.requests.methods, page.texts(".title")]).toEqual([[GitHubNames.readSignInMethod, GitHubNames.useFolderMethod, GitHubNames.readBranchPullRequestMethod],
      ["#7 Sample pull request title"]]);
  });

  it("asks nothing for a new remote while signed out", async () => {
    const page = new Page();
    await page.openAsync(HostSignIn.signedOut());
    await page.setAsync("remote", new GitRemote("origin", "github.com", "example-owner/example-repository", RemoteTransport.Https));

    expect(page.requests.methods).toEqual([GitHubNames.readSignInMethod]);
  });

  it("keeps the pull request shown, marked busy, while it reads again for a new HEAD", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    const release = page.requests.hold(GitHubNames.readBranchPullRequestMethod);
    await page.openAsync(signedIn);
    const shown = page.element.querySelector(".pr")?.getAttribute("aria-busy");
    page.fixture?.componentRef.setInput("head", "fedcba9876543210fedcba9876543210fedcba98");
    await page.requests.askedAsync(4);
    const reading = [page.texts(".title"), page.element.querySelector(".pr")?.getAttribute("aria-busy")];
    release(answer.toJson());
    await page.settleAsync();

    expect([shown, reading, page.element.querySelector(".pr")?.getAttribute("aria-busy")])
      .toEqual([null, [["#7 Sample pull request title"], "true"], null]);
  });

  it("drops the card once a new HEAD reads no pull request", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, none.toJson());
    await page.setAsync("head", "fedcba9876543210fedcba9876543210fedcba98");

    expect(page.text).toEqual("No pull request for this branch");
  });

  it("drops a sign-in answer that a newer sign-in change overtook", async () => {
    const page = new Page();
    const release = page.requests.hold(GitHubNames.readSignInMethod);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.create(null);
    await page.requests.askedAsync(1);
    page.context.raiseEvent(GitHubNames.signInChangedEvent, signedIn.toJson());
    release(HostSignIn.signedOut().toJson());
    await page.settleAsync();

    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("drops a failure for a branch it has left", async () => {
    const page = new Page();
    const reject = page.requests.holdFailure(GitHubNames.readBranchPullRequestMethod);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.create(signedIn);
    await page.requests.askedAsync(3);
    page.fixture?.componentRef.setInput("branch", "feature/other");
    await page.untilAsync(() => page.texts(".title")[0] === "#7 Sample pull request title");
    reject(new WindowFailure("GitHub didn't answer."));
    await page.settleAsync();

    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["#7 Sample pull request title"]]);
  });

  it("follows the open pull request it shows, reads it again, fresh, when an event names it, and lets go once it is merged", async () => {
    const page = new Page();
    const draft: BranchPullRequest = Page.pullRequestIn(ReferenceState.Draft);
    const merged: BranchPullRequest = Page.pullRequestIn(ReferenceState.Merged);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson(), draft.toJson(), merged.toJson());
    await page.openAsync(signedIn);
    const changed = new HostReferenceList([pullRequest.reference]).toJson();

    page.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, changed);
    await page.settleAsync();
    const asDraft: readonly unknown[] = page.followed;
    page.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, changed);
    await page.settleAsync();
    page.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, changed);
    await page.settleAsync();

    const reads: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
    expect([asDraft, page.followed, reads]).toEqual([["example-owner/example-repository#7"], ["example-owner/example-repository#7", ""], 3]);
    expect(page.requests.payloads.at(-1)).toEqual(new BranchQuery("github.com", "example-owner/example-repository", "feature/readme", HEAD, true).toJson());
  });

  it("reads its checks again, fresh, when a run they belong to was changed from the run's page, and not for another run", async () => {
    const page = new Page();
    const checked: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Linux x64", CheckState.Succeeded, `${runs}1/job/5`)]);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, checked.toJson(), none.toJson(), none.toJson());
    await page.openAsync(signedIn);
    const reads: number[] = [];
    for (const id of ["2", "1", "1"]) {
      ChangedRuns.add(page.context, new HostActivityReference("git-github", "example-owner", "example-repository", ReferenceKind.Run, id));
      await page.settleAsync();
      reads.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);
    }

    expect(reads).toEqual([1, 2, 2]);
    expect(page.requests.payloads.at(-1)).toEqual(new BranchQuery("github.com", "example-owner/example-repository", "feature/readme", HEAD, true).toJson());
  });

  it("reads nothing for a changed run while it shows no pull request", async () => {
    const page = await new Page().openAsync(HostSignIn.signedOut());
    ChangedRuns.add(page.context, new HostActivityReference("git-github", "example-owner", "example-repository", ReferenceKind.Run, "1"));
    await page.settleAsync();

    expect(page.requests.methods).not.toContain(GitHubNames.readBranchPullRequestMethod);
  });

  it("lets go of its pull request behind another tab, where Desktop checks the page no more, and follows it again once it is shown", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson());
    await page.openAsync(signedIn);
    const changes = page.fixture?.componentRef.injector.get(ChangeDetectorRef);

    page.shown.set(false);
    changes?.detach();
    await page.settleAsync();
    const behind: readonly unknown[] = page.followed;
    page.shown.set(true);
    changes?.reattach();
    await page.settleAsync();

    expect([behind, page.followed]).toEqual([["example-owner/example-repository#7", ""],
      ["example-owner/example-repository#7", "", "example-owner/example-repository#7"]]);
  });

  it("follows no pull request on an Enterprise server, and none for a branch without one", async () => {
    const page = new Page();
    const reference = new HostReference("git-github", "example-owner", "example-repository", 7, undefined, "github.example.com");
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, Page.pullRequestIn(ReferenceState.Open, reference).toJson(), none.toJson());
    await page.openAsync(signedIn);
    await page.setAsync("branch", "feature/other");

    expect(page.followed).toEqual([]);
  });

  describe("while a check runs", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("reads the pull request again, fresh, every 20 seconds until every check has finished, showing a finished check without a new commit", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson(), answer.toJson(), answer.toJson(), finished.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);

      window.dispatchEvent(new Event("focus"));
      await page.untilAsync(() => page.texts(".check").includes("macOS arm64 Running"));
      await vi.advanceTimersByTimeAsync(19_999);
      const early: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      await vi.advanceTimersByTimeAsync(1);
      await page.requests.askedAsync(5);
      await vi.advanceTimersByTimeAsync(20_000);
      await page.untilAsync(() => page.texts(".check").length === 1);
      await vi.advanceTimersByTimeAsync(120_000);

      const fresh: BranchQuery = new BranchQuery("github.com", "example-owner/example-repository", "feature/readme", HEAD, true);
      expect([early, page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([2, 4]);
      expect(page.requests.payloads.slice(-3)).toEqual([fresh.toJson(), fresh.toJson(), fresh.toJson()]);
      expect(page.texts(".check")).toEqual(["check_circle Linux x64 Passed"]);
    });

    it("waits as long as GitHub's rate limit asks before it reads again, on the window's focus too, keeping the checks it shows", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson(), answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new RuntimeRequestException(FailureCode.Unavailable, "GitHub's rate limit for this account is used up.",
        { rateLimitedUntil: Date.now() + 300_000 }));
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson());

      window.dispatchEvent(new Event("focus"));
      await page.untilAsync(() => page.texts(".check").includes("macOS arm64 Running"));
      await vi.advanceTimersByTimeAsync(20_000);
      await page.requests.askedAsync(5);
      await vi.advanceTimersByTimeAsync(279_000);
      window.dispatchEvent(new Event("focus"));
      const waited: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      const shown: string[] = page.texts(".check");
      await vi.advanceTimersByTimeAsync(1_000);
      await page.untilAsync(() => page.texts(".check").length === 1);

      expect([waited, page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([3, 4]);
      expect([shown.length, page.element.querySelector("[role=alert]")]).toEqual([5, null]);
    });

    it("reads every minute while the window is in the background, not while the card is out of the page, and on the window's focus once 20 seconds passed since its last read", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      const page = new Page();
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson());
      page.requests.always(GitHubNames.readBranchPullRequestMethod, answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const counts: number[] = [];
      window.dispatchEvent(new Event("focus"));
      const early: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      await vi.advanceTimersByTimeAsync(20_000);

      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(4);
      await vi.advanceTimersByTimeAsync(59_999);
      counts.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);
      await vi.advanceTimersByTimeAsync(1);
      await page.requests.askedAsync(5);
      counts.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);
      const parent: HTMLElement | null = page.element.parentElement;
      page.element.remove();
      await vi.advanceTimersByTimeAsync(180_000);
      counts.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);
      parent?.append(page.element);
      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(6);
      counts.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);
      page.fixture?.destroy();
      await vi.advanceTimersByTimeAsync(180_000);
      counts.push(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length);

      expect([early, ...counts]).toEqual([1, 2, 3, 3, 4, 4]);
    });

    it("holds a read that comes due while the part is hidden, and the window's focus, until the part is shown again", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson());
      page.requests.always(GitHubNames.readBranchPullRequestMethod, answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(4);

      page.shown.set(false);
      await vi.advanceTimersByTimeAsync(60_000);
      window.dispatchEvent(new Event("focus"));
      const hidden: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      page.shown.set(true);
      await page.requests.askedAsync(5);

      expect([hidden, page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([2, 3]);
    });

    it("reads again 20 seconds after a fresh read fails while a check runs, when the failure names no usable wait, and stops once every check has finished", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson(), answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new RuntimeRequestException(FailureCode.Unavailable, "GitHub didn't answer."));
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new RuntimeRequestException(FailureCode.Unavailable, "GitHub didn't answer.", { rateLimitedUntil: 1.5 }));
      page.requests.answer(GitHubNames.readBranchPullRequestMethod, finished.toJson());
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
      const counts: number[] = [];

      window.dispatchEvent(new Event("focus"));
      await page.untilAsync(() => page.texts(".check").includes("macOS arm64 Running"));
      for (let step = 0; step < 3; step++) {
        await vi.advanceTimersByTimeAsync(20_000);
        await page.requests.askedAsync(step + 5);
        counts.push(page.texts(".check").length);
      }
      await vi.advanceTimersByTimeAsync(20_000);
      await page.untilAsync(() => page.texts(".check").length === 1);
      await vi.advanceTimersByTimeAsync(20_000);
      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(9);
      await vi.advanceTimersByTimeAsync(120_000);

      expect([counts, page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([[5, 5, 5], 7]);
      expect([page.texts(".check"), page.element.querySelector("[role=alert]")]).toEqual([["check_circle Linux x64 Passed"], null]);
    });

    it("reads again every 3 minutes once every check has finished, and not while the pull request is live, whose events tell of its changes", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.always(GitHubNames.readBranchPullRequestMethod, finished.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(4);
      page.context.raiseEvent(GitHubNames.livePullRequestsChangedEvent, new HostReferenceList([pullRequest.reference]).toJson());
      await vi.advanceTimersByTimeAsync(180_000);
      const live: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      page.context.raiseEvent(GitHubNames.livePullRequestsChangedEvent, new HostReferenceList([]).toJson());
      await vi.advanceTimersByTimeAsync(180_000);
      await page.requests.askedAsync(5);

      expect([live, page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([2, 3]);
    });

    it("says GitHub didn't answer when a fresh read fails with no pull request shown yet, still says so while it reads again 3 minutes later, and shows what answers", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
      page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);

      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(4);
      const release = page.requests.hold(GitHubNames.readBranchPullRequestMethod);
      await vi.advanceTimersByTimeAsync(179_000);
      const early: number = page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
      await vi.advanceTimersByTimeAsync(1_000);
      await page.requests.askedAsync(5);
      const failed: string[] = page.texts("[role=alert]");
      release(finished.toJson());
      await page.untilAsync(() => page.texts(".check").length === 1);

      expect([early, failed, page.texts("[role=alert]")]).toEqual([2,
        ["error GitHub didn't answer. Try again to read this branch's pull request. Try again"], []]);
    });
  });

  it("says when GitHub doesn't answer, and reads again on Try again", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    const failed = page.texts("[role=alert]");
    await page.clickAsync("Try again");

    expect(failed).toEqual(["error GitHub didn't answer. Try again to read this branch's pull request. Try again"]);
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.readBranchPullRequestMethod} request failed: WindowFailure: GitHub didn't answer.`]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["#7 Sample pull request title"]]);
  });

  it("moves the focus to the pull request's title when Try again goes as it is used, never to the page", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.readBranchPullRequestMethod, new WindowFailure("GitHub didn't answer."));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    const focused = await focusedAfterAsync(page, "Try again");

    expect(focused).toBe("#7 Sample pull request title");
  });

  it("moves the focus to a surviving button when Sign in, Open the page again or Cancel goes as it is used, never to the page", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    page.requests.answer(GitHubNames.cancelSignInMethod, HostSignIn.signedOut().toJson());
    await page.openAsync(HostSignIn.signedOut());
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("No browser.");
    });

    const afterSignIn = await focusedAfterAsync(page, "Sign in to GitHub");
    page.context.answer("openLinkAsync", async () => undefined);
    const afterOpenAgain = await focusedAfterAsync(page, "Open the page again");
    const afterCancel = await focusedAfterAsync(page, "Cancel");

    expect([afterSignIn, afterOpenAgain, afterCancel]).toEqual(["Copy code", "Cancel", "Sign in to GitHub"]);
  });

  it("says when the sign-in can't be read, and reads it again on Try again", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.readSignInMethod, new WindowFailure("GitHub didn't answer."));
    await page.openAsync(null);
    const failed = !Object.isNull(page.element.querySelector("[role=alert]"));
    page.requests.answer(GitHubNames.readSignInMethod, HostSignIn.signedOut().toJson());
    await page.clickAsync("Try again");

    expect([failed, page.element.querySelector("[role=alert]"), page.requests.methods]).toEqual([true, null,
      [GitHubNames.readSignInMethod, GitHubNames.readSignInMethod]]);
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.readSignInMethod} request failed: WindowFailure: GitHub didn't answer.`]);
  });

  it.each([
    ["the sign-in's read", GitHubNames.readSignInMethod, null],
    ["the pull request's read", GitHubNames.readBranchPullRequestMethod, signedIn],
    ["the folder's use", GitHubNames.useFolderMethod, signedIn]
  ])("passes on a failure of %s that isn't the window's, rather than saying GitHub didn't answer", async (_, method, first) => {
    const page = new Page();
    const unexpected = new TypeError("Unexpected.");
    page.requests.fail(method, unexpected);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    const rejected = UnhandledRejections.nextAsync();
    await page.openAsync(first);

    expect(await rejected).toBe(unexpected);
    expect([page.logs, page.element.querySelector("[role=alert]")]).toEqual([[], null]);
  });

  it("passes on a failure to open the pull request that isn't the window's, rather than saying the page couldn't be opened", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    const unexpected = new TypeError("Unexpected.");
    page.context.answer("openLinkAsync", async () => {
      throw unexpected;
    });
    const rejected = UnhandledRejections.nextAsync();
    await page.clickElementAsync(".title");

    expect(await rejected).toBe(unexpected);
    expect([page.logs, page.element.querySelector("[role=alert]")]).toEqual([[], null]);
  });

  it("offers to sign in when signed out, copies the code and opens GitHub's page in the system's browser while the in-app browser takes other links, copies it again and cancels", async () => {
    const page = new Page();
    page.registerInAppBrowser();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    page.requests.answer(GitHubNames.cancelSignInMethod, HostSignIn.signedOut().toJson());
    await page.openAsync(HostSignIn.signedOut());
    const onClipboardAtOpen: string[][] = [];
    page.context.answer("openLinkAsync", async () => {
      onClipboardAtOpen.push([...page.clipboard]);
    });
    const signedOut = page.text;
    await page.clickAsync("Sign in to GitHub");
    const waiting = page.text;
    await page.clickAsync("Copy code");
    await page.clickAsync("Cancel");

    expect(signedOut).toBe("Sign in to GitHub to see this branch's pull request and its checks. Sign in to GitHub");
    expect(waiting).toBe("Paste the code WDJB-MJHT on GitHub's page; it's copied. Copy code Cancel");
    expect([page.links, page.clipboard, page.requests.methods]).toEqual([[code.verificationUri], [code.userCode, code.userCode],
      [GitHubNames.readSignInMethod, GitHubNames.startSignInMethod, GitHubNames.cancelSignInMethod]]);
    expect(onClipboardAtOpen).toEqual([[code.userCode]]);
    expect(page.places).toEqual([LinkPlace.System]);
    expect(page.text).toContain("Sign in to GitHub to see this branch's pull request and its checks.");
  });

  it("says a code is copied only while it is the code the clipboard took, not for a newer one started elsewhere", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync(HostSignIn.signedOut());
    await page.clickAsync("Sign in to GitHub");
    const copied = page.text;

    const other = new DeviceCode("QXRT-PLMN", code.verificationUri, code.expiresAt);
    page.context.raiseEvent(GitHubNames.signInChangedEvent, HostSignIn.waiting(other).toJson());
    await page.settleAsync();

    expect([copied, page.text]).toEqual(["Paste the code WDJB-MJHT on GitHub's page; it's copied. Copy code Cancel",
      "Enter QXRT-PLMN on GitHub to sign in. Copy code Cancel"]);
  });

  it("still opens GitHub's page when the clipboard refuses the code, and asks the person to enter it instead of saying it's copied", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync(HostSignIn.signedOut());
    page.refuseClipboard();

    await page.clickAsync("Sign in to GitHub");

    expect([page.text, page.links, page.clipboard]).toEqual(["Enter WDJB-MJHT on GitHub to sign in. Copy code Cancel", [code.verificationUri],
      [code.userCode]]);
  });

  it("keeps the code shown and copyable when GitHub's page can't open, and opens the page again in the system's browser from the failure's notice", async () => {
    const page = new Page();
    page.registerInAppBrowser();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    await page.openAsync(HostSignIn.signedOut());
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("No browser.");
    });
    await page.clickAsync("Sign in to GitHub");
    const failed = page.texts(".notice");
    page.context.answer("openLinkAsync", async () => undefined);
    await page.clickAsync("Open the page again");

    expect(failed).toEqual([
      "Paste the code WDJB-MJHT on GitHub's page; it's copied. Copy code Cancel",
      "error The page couldn't be opened; the app's log has the details. Open the page again"
    ]);
    expect([page.links, page.element.querySelector("[role=alert]"), page.texts(".notice")])
      .toEqual([[code.verificationUri, code.verificationUri], null, ["Paste the code WDJB-MJHT on GitHub's page; it's copied. Copy code Cancel"]]);
    expect(page.logs).toEqual([`The GitHub module couldn't open ${code.verificationUri}: WindowFailure: No browser.`]);
    expect(page.places).toEqual([LinkPlace.System, LinkPlace.System]);
  });

  it("says and logs a sign-in that doesn't start, and offers the sign-in again on Try again", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.startSignInMethod, new WindowFailure("GitHub didn't answer."));
    await page.openAsync(HostSignIn.signedOut());
    await page.clickAsync("Sign in to GitHub");
    const failed = page.texts("[role=alert]");
    await page.clickAsync("Try again");

    expect(failed).toEqual(["error GitHub's sign-in didn't answer. Try again. Try again"]);
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.startSignInMethod} request failed: WindowFailure: GitHub didn't answer.`]);
    expect([page.links, page.element.querySelector("[role=alert]"), page.text])
      .toEqual([[], null, "Sign in to GitHub to see this branch's pull request and its checks. Sign in to GitHub"]);
  });

  it("drops the notice of GitHub's page that didn't open once the sign-in finishes", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.startSignInMethod, HostSignIn.waiting(code).toJson());
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("No browser.");
    });
    await page.clickAsync("Sign in to GitHub");
    const failed = page.texts("[role=alert]");
    page.context.raiseEvent(GitHubNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect(failed).toEqual(["error The page couldn't be opened; the app's log has the details. Open the page again"]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["#7 Sample pull request title"]]);
  });

  it("drops a failure notice once the sign-in changes, and shows the new sign-in", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.startSignInMethod, new WindowFailure("GitHub didn't answer."));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());
    await page.clickAsync("Sign in to GitHub");
    const failed = page.texts("[role=alert]");
    page.context.raiseEvent(GitHubNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect(failed).toEqual(["error GitHub's sign-in didn't answer. Try again. Try again"]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["#7 Sample pull request title"]]);
  });

  it("reads the pull request once the sign-in finishes, and stops following the sign-in when it goes", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());
    page.context.raiseEvent(GitHubNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();
    const shown = page.texts(".title");
    page.fixture?.destroy();

    expect([shown, page.context.activeCallsOf("onEvent").filter(t => t[0] === GitHubNames.signInChangedEvent).length]).toEqual([["#7 Sample pull request title"], 0]);
  });

  it("names the account it reads the repository with once several are signed in, and switches to another from its menu, reading the pull request again", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson(), none.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
    page.requests.answer(GitHubNames.pickAccountMethod, new RepositoryAccount(1).toJson());
    await page.openAsync(signedIn);
    const shown = page.texts(".account");

    await page.clickAsync("Switch account");
    await page.untilAsync(() => menuRows().length === 2);
    const menu = menuRows();
    document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
    await page.untilAsync(() => page.texts(".account .notice-text").join() === "Account: example-user");
    await page.untilAsync(() => page.texts(".notice-text").includes("No pull request for this branch"));

    expect([shown, menu]).toEqual([["Account: lee Switch account"], [["example-user", "false"], ["lee", "true"]]]);
    expect(page.requests.payloads.filter((_, i) => page.requests.methods[i] !== GitHubNames.readBranchPullRequestMethod))
      .toEqual([null, folder.toJson(), repository.toJson(), new AccountPick("github.com", "example-owner/example-repository", 1).toJson()]);
    expect(page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod)).toHaveLength(2);
  });

  it("shows the account picked in one window in another window too, and reads the pull request there again", async () => {
    const page = new Page();
    const other = new Page();
    for (const { context, requests } of [page, other]) {
      onTestFinished(AccountEvents.follow(context, t => GitHubAccountList.change(context, t)));
      GitHubAccountList.show(context, accountsOf(signedIn, lee));
      requests.always(GitHubNames.readBranchPullRequestMethod, answer.toJson());
      requests.always(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(1).toJson());
    }
    page.requests.answer(GitHubNames.pickAccountMethod, new RepositoryAccount(2).toJson());
    other.requests.answer(GitHubNames.readSignInMethod, signedIn.toJson());
    await page.openAsync(signedIn);
    const beside: HTMLElement = openBeside(other);
    const readsBeside = (): number => other.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length;
    await Wait.until(() => expect(wordsOf(beside)).toContain("Account: example-user"));
    const before = readsBeside();

    await page.clickAsync("Switch account");
    await Wait.until(() => expect(menuRows()).toHaveLength(2));
    document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[1]?.click();
    await Wait.until(() => expect(page.requests.payloads.filter((_, i) => page.requests.methods[i] === GitHubNames.pickAccountMethod))
      .toEqual([new AccountPick("github.com", "example-owner/example-repository", 2).toJson()]));
    for (const { context, requests } of [page, other]) {
      requests.always(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
      context.raiseEvent(GitHubNames.accountsChangedEvent, accountsOf(signedIn, lee).toJson());
    }

    await Wait.until(() => expect([page.text, wordsOf(beside)]).toEqual([expect.stringContaining("Account: lee"), expect.stringContaining("Account: lee")]));
    await Wait.until(() => expect(readsBeside()).toBe(before + 1));
  });

  it("offers a GitHub Enterprise remote only the accounts on its server, and github.com's remote none of them", async () => {
    const page = new Page();
    const mona: HostSignIn = HostSignIn.signedIn(new HostAccount("mona", null, null, ["repo"]));
    GitHubAccountList.show(page.context, new HostAccountList([new HostAccountEntry(1, signedIn), new HostAccountEntry(2, mona, "ghe.example.com"),
      new HostAccountEntry(3, lee, "ghe.example.com"), new HostAccountEntry(4, lee, "github.example.org")]));
    page.requests.always(GitHubNames.readBranchPullRequestMethod, none.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(3).toJson());
    await page.openAsync(signedIn, "feature/readme", new GitRemote("origin", "GHE.example.com", "example-owner/example-repository", RemoteTransport.Https));
    const shown = page.texts(".account");

    await page.clickAsync("Switch account");
    await page.untilAsync(() => menuRows().length === 2);
    const menu = menuRows();
    page.fixture?.componentRef.setInput("remote", remote);
    await page.settleAsync();

    expect([shown, menu, page.texts(".account")]).toEqual([["Account: lee Switch account"], [["mona", "false"], ["lee", "true"]], []]);
  });

  it("says the remote's address picks the account its user name names, offering no switch that couldn't take effect", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2, undefined, true).toJson());
    await page.openAsync(signedIn);
    await page.untilAsync(() => page.texts(".account").length === 1);

    expect([page.texts(".account"), page.element.querySelector(".account button"), page.requests.methods.includes(GitHubNames.pickAccountMethod)])
      .toEqual([["Account: lee, picked by the remote's address"], null, false]);
  });

  it("reads nothing about the repository until the window's folder is in use, so the account its remote's user name names reads the very first time", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    const release = page.requests.hold(GitHubNames.useFolderMethod);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
    page.create(signedIn);
    await page.requests.askedAsync(2);
    const waiting = [...page.requests.methods];
    release(new RepositoryAccount(2).toJson());
    await page.untilAsync(() => page.texts(".account .notice-text").join() === "Account: lee");
    await page.settleAsync();

    expect([waiting, page.requests.payloads[1]]).toEqual([[GitHubNames.readSignInMethod, GitHubNames.useFolderMethod], folder.toJson()]);
    expect([...page.requests.methods].slice(2).sort()).toEqual([GitHubNames.readBranchPullRequestMethod, GitHubNames.readRepositoryAccountMethod]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("sends no read for a repository the row left while its folder's use waited", async () => {
    const page = new Page();
    const other: GitRemote = new GitRemote("origin", "github.com", "example-owner/other", RemoteTransport.Https);
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    const release = page.requests.hold(GitHubNames.useFolderMethod);
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
    page.create(signedIn);
    await page.requests.askedAsync(2);
    page.fixture?.componentRef.setInput("remote", other);
    await page.untilAsync(() => page.texts(".account .notice-text").join() === "Account: lee");
    release(new RepositoryAccount(1).toJson());
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect(page.requests.payloads.filter((_, i) => page.requests.methods[i] !== GitHubNames.readSignInMethod && page.requests.methods[i] !== GitHubNames.useFolderMethod))
      .toEqual([new BranchQuery("github.com", "example-owner/other", "feature/readme", HEAD).toJson(), new RepositoryQuery("github.com", "example-owner/other").toJson()]);
    expect(page.texts(".title")).toEqual(["#7 Sample pull request title"]);
  });

  it("logs a folder's use that fails and reads all the same, and drops one for a folder or remote the row has left", async () => {
    const page = new Page();
    const other: GitRemote = new GitRemote("upstream", "github.com", "example-owner/example-repository", RemoteTransport.Https);
    const reject = page.requests.holdFailure(GitHubNames.useFolderMethod);
    page.requests.fail(GitHubNames.useFolderMethod, new WindowFailure("Not connected."));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson(), answer.toJson());
    page.create(signedIn);
    await page.requests.askedAsync(2);
    page.fixture?.componentRef.setInput("remote", other);
    await page.untilAsync(() => page.texts(".title").length === 1);
    const shown = page.texts(".title");
    reject(new WindowFailure("Too late."));
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([shown, page.requests.methods]).toEqual([["#7 Sample pull request title"],
      [GitHubNames.readSignInMethod, GitHubNames.useFolderMethod, GitHubNames.useFolderMethod, GitHubNames.readBranchPullRequestMethod]]);
    expect(page.requests.payloads[2]).toEqual(new FolderQuery("/work/example-repository", "upstream").toJson());
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.useFolderMethod} request failed: WindowFailure: Not connected.`,
      `The GitHub module's ${GitHubNames.useFolderMethod} request failed: WindowFailure: Too late.`]);
  });

  it("names no account, and asks for none, while only one is signed in", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, HostSignIn.signedOut()));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect([page.element.querySelector(".account"), page.requests.methods]).toEqual([null,
      [GitHubNames.readSignInMethod, GitHubNames.useFolderMethod, GitHubNames.readBranchPullRequestMethod]]);
  });

  it("reads the pull request with an added account while the first is signed out", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(HostSignIn.signedOut(), lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());

    expect([page.texts(".title"), page.element.querySelector(".account")]).toEqual([["#7 Sample pull request title"], null]);
  });

  it("reads the account again when the accounts change, keeping the pull request when it stays the same, and drops the line once one is left", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson(), new RepositoryAccount(2).toJson());
    await page.openAsync(signedIn);

    GitHubAccountList.show(page.context, accountsOf(signedIn, lee, HostSignIn.signedIn(new HostAccount("example-bot", null, null, []))));
    await page.settleAsync();
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();
    const withThree = page.texts(".account .notice-text");
    GitHubAccountList.show(page.context, accountsOf(signedIn));
    await page.settleAsync();

    expect([withThree, page.element.querySelector(".account"), page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length,
      page.requests.methods.filter(t => t === GitHubNames.readRepositoryAccountMethod).length]).toEqual([["Account: lee"], null, 1, 2]);
  });

  it("drops an account answer for a repository the row no longer shows", async () => {
    const page = new Page();
    const other: GitRemote = new GitRemote("origin", "github.com", "example-owner/other", RemoteTransport.Https);
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson(), answer.toJson());
    const release = page.requests.hold(GitHubNames.readRepositoryAccountMethod);
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(1).toJson());
    page.create(signedIn);
    while (!page.requests.methods.includes(GitHubNames.readRepositoryAccountMethod))
      await page.requests.askedAsync(page.requests.answered.length + 1);

    page.fixture?.componentRef.setInput("remote", other);
    while (page.requests.methods.filter(t => t === GitHubNames.readRepositoryAccountMethod).length < 2)
      await page.requests.askedAsync(page.requests.answered.length + 1);
    release(new RepositoryAccount(2).toJson());
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.texts(".account .notice-text"), page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length]).toEqual([["Account: example-user"], 2]);
  });

  it.each([["answered", false], ["failed", true]] as const)("drops a switch %s for a repository the row no longer shows", async (_, fails) => {
    const page = new Page();
    const other: GitRemote = new GitRemote("origin", "github.com", "example-owner/other", RemoteTransport.Https);
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson(), answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson(), new RepositoryAccount(2).toJson());
    const fail = fails ? page.requests.holdFailure(GitHubNames.pickAccountMethod) : null;
    const release = fails ? null : page.requests.hold(GitHubNames.pickAccountMethod);
    await page.openAsync(signedIn);
    await page.clickAsync("Switch account");
    await page.untilAsync(() => menuRows().length === 2);
    document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
    while (!page.requests.methods.includes(GitHubNames.pickAccountMethod))
      await page.requests.askedAsync(page.requests.answered.length + 1);

    page.fixture?.componentRef.setInput("remote", other);
    while (page.requests.methods.filter(t => t === GitHubNames.readRepositoryAccountMethod).length < 2)
      await page.requests.askedAsync(page.requests.answered.length + 1);
    await page.requests.answered[page.requests.methods.lastIndexOf(GitHubNames.readRepositoryAccountMethod)];
    fail?.(new WindowFailure("Not connected."));
    release?.(new RepositoryAccount(1).toJson());
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.texts(".account .notice-text"), page.element.querySelector("[role=alert]"), page.requests.methods.filter(t => t === GitHubNames.readBranchPullRequestMethod).length])
      .toEqual([["Account: lee"], null, 2]);
  });

  it("logs an account read that fails and names no account, and passes on a failure that isn't the window's", async () => {
    const page = new Page();
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.fail(GitHubNames.readRepositoryAccountMethod, new WindowFailure("Not connected."));
    await page.openAsync(signedIn);
    const failed = [page.element.querySelector(".account"), page.logs];
    TestBed.resetTestingModule();
    const unexpected = new TypeError("Unexpected.");
    const second = new Page();
    GitHubAccountList.show(second.context, accountsOf(signedIn, lee));
    second.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    second.requests.fail(GitHubNames.readRepositoryAccountMethod, unexpected);
    const rejected = UnhandledRejections.nextAsync();
    await second.openAsync(signedIn);

    expect(failed).toEqual([null, [`The GitHub module's ${GitHubNames.readRepositoryAccountMethod} request failed: WindowFailure: Not connected.`]]);
    expect(await rejected).toBe(unexpected);
  });

  it("posts an error notification titled Switch account saying GitHub didn't switch it, and logs why, when the pick fails, and passes on a failure that isn't the window's", async () => {
    const page = new Page();
    page.context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    GitHubAccountList.show(page.context, accountsOf(signedIn, lee));
    page.requests.answer(GitHubNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(GitHubNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
    page.requests.fail(GitHubNames.pickAccountMethod, new WindowFailure("Not connected."));
    const unexpected = new TypeError("Unexpected.");
    page.requests.fail(GitHubNames.pickAccountMethod, unexpected);
    await page.openAsync(signedIn);
    const pick = async (): Promise<void> => {
      await page.clickAsync("Switch account");
      await page.untilAsync(() => menuRows().length === 2);
      document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
      await page.settleAsync();
    };

    await pick();
    const failed = [page.context.callsOf("postNotificationAsync"), page.element.querySelector("[role=alert]"), page.logs];
    const rejected = UnhandledRejections.nextAsync();
    await pick();

    expect(failed).toEqual([[[new NotificationPost(QualifiedName.parse("git-github.actionFailed"), null, "Switch account", "GitHub didn't switch the account. Try again.",
      NotificationSeverity.Error, null, [], null)]], null, [`The GitHub module's ${GitHubNames.pickAccountMethod} request failed: WindowFailure: Not connected.`]]);
    expect(await rejected).toBe(unexpected);
    expect(page.context.callsOf("postNotificationAsync")).toHaveLength(1);
  });
});
